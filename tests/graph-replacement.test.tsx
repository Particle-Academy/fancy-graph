// @vitest-environment jsdom
import { act, createRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import * as THREE from "@particle-academy/fancy-3d-three/three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GraphView, type GraphViewHandle, type GraphViewProps } from "../src/react/GraphView";
import { GraphView3D, type GraphScene3DHandle } from "../src/three/GraphScene";
import type { StageLike, LayerFrame3D } from "../src/three/types";
import type { GraphData, IndexedGraph } from "../src/types";
import { parseColor } from "../src/color";
import { resolveTheme, typeColorsFor } from "../src/theme";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Only the WebGL host is replaced. GraphView3D, its React effects and the real
// StageEngine run; the same replacements below exercise both public views.
let stage: StageLike;
vi.mock("@particle-academy/fancy-3d-three/react", () => ({
  Stage: ({ children }: { children: ReactNode }) => children,
  useStage: () => stage,
}));

const line = (g: IndexedGraph, out: Float32Array) => {
  g.nodes.forEach((_, i) => { out[i * 3] = (i - (g.nodes.length - 1) / 2) * 90; });
};
const graph = (ids: string[], color = "#ff0000", group = "old", size = 8): GraphData => ({
  nodes: ids.map((id) => ({ id, label: `${group}:${id}`, color, group, size })), links: [],
});

let root: Root;
let container: HTMLDivElement;
let draws: { id: string; color: string; size: number; selected: boolean; hovered: boolean; focused: boolean; state: number }[];
let frame3D: LayerFrame3D | undefined;
beforeEach(() => {
  draws = [];
  frame3D = undefined;
  const ctx = new Proxy({}, { get: (_, key) => key === "measureText" ? () => ({ width: 10 }) : () => {}, set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ctx as CanvasRenderingContext2D);
  // Do not let wall-clock frames hide the first explicit post-update frame.
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  container = document.createElement("div");
  document.body.append(container);
  const canvas = document.createElement("canvas");
  Object.defineProperties(canvas, { clientWidth: { value: 600 }, clientHeight: { value: 400 } });
  const overlayRoot = document.createElement("div");
  const camera = new THREE.PerspectiveCamera(50, 1.5, 0.1, 10000);
  camera.position.set(0, 0, 500);
  const target = new THREE.Vector3();
  stage = { canvas, overlayRoot, camera, scene: new THREE.Scene(),
    renderer: { getPixelRatio: () => 1 } as THREE.WebGLRenderer,
    controls: { target, update: () => camera.lookAt(target) }, onFrame: () => () => {},
  };
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function view(mode: "2d" | "3d") {
  const two = createRef<GraphViewHandle>();
  const three = createRef<GraphScene3DHandle>();
  const renderers2D = { node: (_ctx: CanvasRenderingContext2D, d: import("../src/render2d/types").NodeDraw2D) => {
    draws.push({ id: d.node.id, color: d.color, size: d.radius / d.zoom, selected: d.selected, hovered: d.hovered, focused: d.focused, state: d.state });
  } };
  const renderers3D = { node: { mount: () => {}, update: (f: LayerFrame3D) => { frame3D = f; }, dispose: () => {} } };
  const handle = () => mode === "2d" ? two.current! : three.current!;
  const frame = () => {
    draws = [];
    act(() => { handle().renderFrame(); });
    if (mode === "3d") {
      const f = frame3D!;
      draws = f.graph.nodes.map((n, i) => ({ id: n.id, color: `#${[...f.colors.slice(i * 3, i * 3 + 3)].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}`,
        size: f.sizes[i], selected: f.selected === i, hovered: f.hovered === i, focused: f.focused === i, state: f.states[i] }));
    }
    return draws;
  };
  const update = (data: GraphData, props: Partial<Omit<GraphViewProps, "ref" | "camera" | "onCameraChange" | "renderers" | "preset">> = {}) => {
    act(() => root.render(mode === "2d"
      ? <GraphView ref={two} data={data} layout={line} reducedMotion width={600} height={400} followFocused={false} flyOnSelect={false} {...props} renderers={renderers2D} />
      : <GraphView3D ref={three} data={data} layout={line} reducedMotion followFocused={false} flyOnSelect={false} {...props} renderers={renderers3D} />));
    return frame();
  };
  const labels = () => [...(mode === "2d" ? container : stage.overlayRoot).querySelectorAll<HTMLElement>("[data-fancy-graph-label]")]
    .filter((el) => el.style.display !== "none").map((el) => el.textContent);
  return { update, frame, handle, labels };
}

describe.each(["2d", "3d"] as const)("%s graph replacement", (mode) => {
  it("grows without remounting and draws the new nodes with their own styles", () => {
    const v = view(mode);
    v.update(graph(["a"]));
    const rootBefore = container.firstElementChild;
    const next = graph(["a", "b", "c"], "#00ff00", "new", 17);
    expect(v.update(next).map((d) => [d.id, d.color, d.size])).toEqual(next.nodes.map((n) => [n.id, n.color, n.size]));
    expect(container.firstElementChild).toBe(rootBefore);
  });

  it("shrinks with removed selection, hover, focus and search results", () => {
    const v = view(mode);
    const props = { selected: "gone", hovered: "gone", focused: "gone", search: "old:gone", neighborhood: true, clusters: "group" as const };
    v.update(graph(["a", "gone"]), props);
    const next = graph(["a"], "#0000ff", "new");
    expect(v.update(next, props)).toEqual([{ id: "a", color: "#0000ff", size: 8, selected: false, hovered: false, focused: false, state: 0 }]);
    expect(v.handle().screenPosition("gone")).toBeNull();
    expect(v.handle().getState().matches).toEqual([]);
    expect([...container.querySelectorAll("[data-fancy-graph-label]")].some((e) => e.textContent?.includes("old:"))).toBe(false);
  });

  it("never gives host style or label callbacks an old or undefined node, even at the same count", () => {
    const v = view(mode);
    let expected = graph(["a", "b"]);
    const check = (n: GraphData["nodes"][number], i: number) => { expect(n).toBe(expected.nodes[i]); };
    const props = { nodeColor: (n: GraphData["nodes"][number], i: number) => { check(n, i); return n.color!; },
      nodeSize: (n: GraphData["nodes"][number], i: number) => { check(n, i); return n.size!; },
      label: (n: GraphData["nodes"][number], i: number) => { check(n, i); return n.label!; }, clusters: "group" as const };
    v.update(expected, props);
    for (const ids of [["x", "y"], ["x", "y", "z"], ["z"]]) {
      expected = graph(ids, "#0000ff", "next", 21);
      expect(v.update(expected, props).map((d) => [d.id, d.color, d.size])).toEqual(expected.nodes.map((n) => [n.id, n.color, n.size]));
      expect(v.handle().getClusters().map((c) => c.id)).toEqual(["next"]);
    }
  });

  it("updates graph-dependent type palettes, sizes and labels at equal node count", () => {
    const v = view(mode);
    const old = graph(["a", "b"]);
    const next = graph(["x", "y"], "#000000", "next", 23);
    for (const n of next.nodes) delete n.color;
    next.nodes[1].group = "other";
    const props = { clusters: "group" as const, theme: "light" as const };
    v.update(old, props);
    const colors = typeColorsFor(resolveTheme("light", null), next.nodes, null);
    expect(v.update(next, props).map((d) => parseColor(d.color))).toEqual(next.nodes.map((n) => parseColor(colors(n.group))));
    expect(draws.map((d) => d.size)).toEqual([23, 23]);
    expect(v.handle().getClusters().map((c) => c.id).sort()).toEqual(["next", "other"]);
  });

  it("changes layout, clusters and cluster labels in the same render as data", () => {
    const v = view(mode);
    v.update(graph(["a"]));
    const next = graph(["x", "y"], "#00ff00", "new");
    const layout = vi.fn((g: IndexedGraph, out: Float32Array) => {
      expect(g.nodes).toEqual(next.nodes);
      g.nodes.forEach((_, i) => { out[i * 3] = i * 100; out[i * 3 + 1] = 40; });
    });
    const clusters = (g: IndexedGraph) => {
      expect(g.nodes).toEqual(next.nodes);
      return [{ id: "new-cluster", label: "NEW", members: [0, 1], center: [50, 40, 0] as [number, number, number], radius: 80 }];
    };
    const clusterLabel = vi.fn((c: import("../src/types").GraphCluster) => { expect(c.id).toBe("new-cluster"); return c.label!; });
    v.update(next, { layout, clusters, clusterLabel });
    expect(layout).toHaveBeenCalledTimes(1);
    expect(v.handle().positionOf("y")).toEqual([100, 40, 0]);
    expect(clusterLabel).toHaveBeenCalled();
  });

  it("replaces cached label text when a selected id and its index stay the same", () => {
    const v = view(mode);
    const label = vi.fn((n: GraphData["nodes"][number]) => n.label!);
    const props = { selected: "a", label };
    v.update(graph(["a", "b"]), props);
    expect(v.labels()).toContain("old:a");
    label.mockClear();
    v.update(graph(["a", "b"], "#00ff00", "new"), props);
    expect(label).toHaveBeenCalled();
    expect(v.labels()).toContain("new:a");
    expect(v.labels()).not.toContain("old:a");
  });

  it("keeps interaction attached to ids when the same indices now hold other nodes", () => {
    const v = view(mode);
    const props = { selected: "a", hovered: "b", focused: "b", search: "old:a", neighborhood: true };
    v.update(graph(["a", "b", "c"]), props);
    const next = graph(["c", "b", "a"]);
    expect(v.update(next, props).map((d) => [d.id, d.selected, d.hovered, d.focused, d.state])).toEqual([
      ["c", false, false, false, 3], ["b", false, true, true, 1], ["a", true, false, false, 1],
    ]);
  });

  it("does not rerun a layout or move the camera when graph and layout are unchanged", () => {
    const v = view(mode);
    const data = graph(["a", "b"]);
    const layout = vi.fn(line);
    v.update(data, { layout });
    act(() => { v.handle().pan(31, -17); v.handle().zoom(1.2); });
    v.frame();
    const camera = v.handle().getCamera();
    const positions = data.nodes.map((n) => v.handle().positionOf(n.id));
    const calls = layout.mock.calls.length;
    v.update(data, { layout, theme: "light", nodeColor: () => "#0000ff" });
    expect(layout).toHaveBeenCalledTimes(calls);
    expect(v.handle().getCamera()).toEqual(camera);
    expect(data.nodes.map((n) => v.handle().positionOf(n.id))).toEqual(positions);
  });
});
