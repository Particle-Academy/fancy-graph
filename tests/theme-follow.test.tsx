// @vitest-environment jsdom
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import * as THREE from "@particle-academy/fancy-3d-three/three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GraphView, type GraphViewHandle, type GraphViewProps } from "../src/index";
import { GraphSceneOnStage, type StageLike } from "../src/three/index";
import { DARK_THEME, LIGHT_THEME } from "../src/theme";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const data = { nodes: [{ id: "a", label: "Alpha", group: "g1" }, { id: "b", label: "Beta", group: "g2" }], links: [{ source: "a", target: "b" }] };
let container: HTMLDivElement;
let root: Root;
let systemDark = false;
let systemListeners: Set<() => void>;

beforeEach(() => {
  const measure = () => ({ width: 10 });
  const other = () => ({ addColorStop() {} });
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(t, k: string) {
      if (k in t) return t[k];
      return k === "measureText" ? measure : other;
    },
    set(t, k: string, v) {
      t[k] = v;
      return true;
    },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
  systemDark = false;
  systemListeners = new Set();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() { return query.includes("color-scheme") && systemDark; },
    addEventListener: (_: string, f: () => void) => query.includes("color-scheme") && systemListeners.add(f),
    removeEventListener: (_: string, f: () => void) => systemListeners.delete(f),
  }));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.documentElement.removeAttribute("class");
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("style");
  document.head.querySelectorAll("style").forEach((s) => s.remove());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const change = (fn: () => void) => act(async () => {
  fn();
  await Promise.resolve();
});
const html = document.documentElement;

describe("GraphView follows the page's theme", () => {
  const view = () => container.querySelector<HTMLElement>("[data-fancy-graph]")!;
  const label = () => view().style.getPropertyValue("--fancy-graph-label");
  function mount(props: Partial<GraphViewProps> = {}) {
    const ref = createRef<GraphViewHandle>();
    act(() => root.render(<GraphView ref={ref} data={data} reducedMotion width={400} height={400} {...props} />));
    return ref;
  }

  it("changes its colours when .dark goes on and off the root", async () => {
    mount();
    expect(label()).toBe(LIGHT_THEME.label);
    await change(() => html.classList.add("dark"));
    expect(label()).toBe(DARK_THEME.label);
    expect(view().dataset.fancyGraphTheme).toBe("dark");
    await change(() => html.classList.remove("dark"));
    expect(label()).toBe(LIGHT_THEME.label);
  });

  it("follows data-theme and the system preference", async () => {
    mount();
    await change(() => html.setAttribute("data-theme", "dark"));
    expect(label()).toBe(DARK_THEME.label);
    await change(() => html.removeAttribute("data-theme"));
    expect(label()).toBe(LIGHT_THEME.label);
    await change(() => {
      systemDark = true;
      systemListeners.forEach((f) => f());
    });
    expect(label()).toBe(DARK_THEME.label);
  });

  it("follows a CSS variable, also with a fixed theme", async () => {
    mount({ theme: "light" });
    await change(() => html.style.setProperty("--fancy-graph-label", "rgb(1, 2, 3)"));
    expect(label()).toBe("rgb(1, 2, 3)");
    await change(() => html.classList.add("dark"));
    expect(view().dataset.fancyGraphTheme).toBe("light");
  });

  it("keeps the camera and the selection", async () => {
    const ref = mount({ defaultSelected: "a" });
    act(() => ref.current!.setCamera({ x: 12, y: 34, zoom: 2 }));
    await change(() => html.classList.add("dark"));
    expect(ref.current!.getCamera()).toMatchObject({ x: 12, y: 34, zoom: 2 });
    expect(ref.current!.getState().selected).toBe("a");
  });

  it("does not redraw for a class that changes no colour", async () => {
    mount();
    const set = vi.spyOn(view().style, "setProperty");
    await change(() => html.classList.add("scrolled"));
    expect(set).not.toHaveBeenCalled();
  });

  it("stops listening when unmounted", () => {
    mount();
    expect(systemListeners.size).toBe(1);
    act(() => root.render(null));
    expect(systemListeners.size).toBe(0);
  });
});

describe("GraphScene on a host's Stage", () => {
  it("reads the theme around the canvas and follows it", async () => {
    const canvas = document.createElement("canvas");
    container.before(canvas);
    const overlayRoot = document.createElement("div");
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
    const stage = { scene: new THREE.Scene(), camera, canvas, overlayRoot, renderer: { getPixelRatio: () => 1 }, onFrame: () => () => {} } as unknown as StageLike;
    html.classList.add("dark");
    act(() => root.render(<GraphSceneOnStage stage={stage} data={data} layout={() => {}} reducedMotion />));
    expect(overlayRoot.style.getPropertyValue("--fancy-graph-label")).toBe(DARK_THEME.label);
    await change(() => html.classList.remove("dark"));
    expect(overlayRoot.style.getPropertyValue("--fancy-graph-label")).toBe(LIGHT_THEME.label);
    canvas.remove();
  });
});
