// @vitest-environment jsdom
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GraphView, type GraphViewHandle, type GraphViewProps } from "../src/react/GraphView";
import type { ChangeMeta } from "../src/react/model";
import type { GraphData, GraphNode, IndexedGraph } from "../src/types";
import type { GraphLayout } from "../src/layout/contract";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
type MoveProps = GraphViewProps & { nodesMovable?: boolean | ((node: GraphNode) => boolean); nodeMoveStep?: number; nodeMoveLargeStep?: number; nodeMoveMargin?: number; onNodeMove?: (id: string, pos: { x: number; y: number }, meta: ChangeMeta) => void };
type MoveHandle = GraphViewHandle & { moveNode(id: string, pos: { x: number; y: number }, opts?: { source?: "user" | "agent" | "api" }): boolean };
const data: GraphData = { nodes: [{ id: "a", label: "Alpha", size: 8 }, { id: "b", label: "Beta", size: 8 }], links: [{ source: "a", target: "b" }] };
const line = (g: IndexedGraph, p: Float32Array) => g.nodes.forEach((_, i) => { p[i * 3] = i * 120 - 60; });
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  const ctx = new Proxy({}, { get: () => () => {}, set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ctx as CanvasRenderingContext2D);
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function mount(initial: Partial<MoveProps> = {}) {
  const ref = createRef<MoveHandle>();
  let props = initial;
  const render = (next: Partial<MoveProps> = props) => {
    props = next;
    act(() => root.render(<GraphView data={data} layout={line} width={400} height={300} reducedMotion followFocused={false} flyOnSelect={false} {...props} ref={ref} />));
  };
  render();
  const h = () => ref.current!;
  const frame = () => act(() => { h().renderFrame(); });
  act(() => { h().setCamera({ x: 0, y: 0, zoom: 2 }, { instant: true }); });
  frame();
  const canvas = container.querySelector("canvas")!;
  const pointer = (type: string, x: number, y: number, pointerType = "mouse", pointerId = 1) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
    Object.defineProperties(e, { pointerType: { value: pointerType }, pointerId: { value: pointerId } });
    act(() => canvas.dispatchEvent(e));
    frame();
  };
  const key = (type: string, value: string, modifiers: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent(type, { key: value, bubbles: true, cancelable: true, ...modifiers });
    act(() => canvas.dispatchEvent(e)); frame(); return e;
  };
  const drag = (dx = 40, dy = -20, pointerType = "mouse") => {
    const p = h().screenPosition("a")!;
    pointer("pointerdown", p.x, p.y, pointerType);
    pointer("pointermove", p.x + dx, p.y + dy, pointerType);
    return { x: p.x + dx, y: p.y + dy };
  };
  return { h, frame, render, canvas, pointer, key, drag };
}

describe("optional 2D node movement", () => {
  it("is off by default: a node drag pans and clicks select", () => {
    const selected = vi.fn(), moved = vi.fn();
    const v = mount({ onSelectedChange: selected, onNodeMove: moved });
    const p = v.h().positionOf("a");
    const end = v.drag(); v.pointer("pointerup", end.x, end.y);
    expect(v.h().positionOf("a")).toEqual(p);
    expect(v.h().getCamera()).toEqual({ x: -20, y: 10, zoom: 2 });
    expect(moved).not.toHaveBeenCalled();
    expect(v.h().moveNode("a", { x: 1, y: 2 })).toBe(false);
    const screen = v.h().screenPosition("a")!;
    v.pointer("pointerdown", screen.x, screen.y); v.pointer("pointerup", screen.x, screen.y);
    expect(selected).toHaveBeenCalledWith("a", { source: "user" });
  });

  it.each(["mouse", "touch", "pen"])("moves with %s in graph units, links follow, and emits once at the end", (kind) => {
    const moved = vi.fn(), selected = vi.fn(), link = vi.fn();
    const v = mount({ nodesMovable: true, onNodeMove: moved, onSelectedChange: selected, renderers: { link } });
    const camera = v.h().getCamera();
    const end = v.drag(40, -20, kind);
    expect(v.h().positionOf("a")).toEqual([-40, -10, 0]);
    expect(link.mock.lastCall?.[1]).toMatchObject({ ax: 120, ay: 130 });
    expect(moved).not.toHaveBeenCalled();
    v.pointer("pointerup", end.x, end.y, kind);
    expect(moved).toHaveBeenCalledExactlyOnceWith("a", { x: -40, y: -10 }, { source: "user" });
    expect(selected).not.toHaveBeenCalled();
    expect(v.h().getCamera()).toEqual(camera);
  });

  it("retains selection below the click threshold and pans the background or a refused node", () => {
    const selected = vi.fn(), moved = vi.fn();
    const v = mount({ nodesMovable: (n) => n.id === "b", onSelectedChange: selected, onNodeMove: moved });
    const b = v.h().screenPosition("b")!;
    v.pointer("pointerdown", b.x, b.y); v.pointer("pointermove", b.x + 1, b.y + 1); v.pointer("pointerup", b.x + 1, b.y + 1);
    expect(selected).toHaveBeenCalledWith("b", { source: "user" });
    const end = v.drag(); v.pointer("pointerup", end.x, end.y);
    expect(v.h().getCamera()).toEqual({ x: -20, y: 10, zoom: 2 });
    v.pointer("pointerdown", 5, 5); v.pointer("pointermove", 25, 15); v.pointer("pointerup", 25, 15);
    expect(v.h().getCamera()).toEqual({ x: -30, y: 5, zoom: 2 });
    expect(moved).not.toHaveBeenCalled();
  });

  it("clamps the whole dragged node inside the default or configured CSS-pixel margin", () => {
    const v = mount({ nodesMovable: true });
    let end = v.drag(10000, -10000); v.pointer("pointerup", end.x, end.y);
    expect(v.h().screenPosition("a")).toMatchObject({ x: 360, y: 40, radius: 16 });
    v.render({ nodesMovable: true, nodeMoveMargin: 40 });
    end = v.drag(-10000, 10000); v.pointer("pointerup", end.x, end.y);
    expect(v.h().screenPosition("a")).toMatchObject({ x: 56, y: 244, radius: 16 });
  });

  it.each(["Escape", "pointercancel", "lostpointercapture", "blur", "window-blur"])("cancels %s without a callback or a pending move", (reason) => {
    const moved = vi.fn();
    const v = mount({ nodesMovable: true, onNodeMove: moved });
    v.canvas.focus();
    const end = v.drag();
    expect(v.h().positionOf("a")).toEqual([-40, -10, 0]);
    if (reason === "Escape") v.key("keydown", "Escape");
    else if (reason === "window-blur") act(() => window.dispatchEvent(new Event("blur")));
    else if (reason === "blur") act(() => v.canvas.dispatchEvent(new FocusEvent("blur")));
    else v.pointer(reason, end.x, end.y);
    v.pointer("pointerup", end.x, end.y);
    expect(v.h().positionOf("a")).toEqual([-60, 0, 0]);
    expect(moved).not.toHaveBeenCalled();
  });

  it("cancels and restores a keyboard move on Escape or focus loss", () => {
    const moved = vi.fn();
    const v = mount({ nodesMovable: true, selected: "a", onNodeMove: moved }); v.canvas.focus();
    v.key("keydown", "ArrowRight", { altKey: true });
    expect(v.h().positionOf("a")).not.toEqual([-60, 0, 0]);
    v.key("keydown", "Escape"); v.key("keyup", "ArrowRight");
    expect(v.h().positionOf("a")).toEqual([-60, 0, 0]);
    v.key("keydown", "ArrowRight", { altKey: true });
    act(() => v.canvas.blur()); v.key("keyup", "Alt");
    expect(v.h().positionOf("a")).toEqual([-60, 0, 0]);
    expect(moved).not.toHaveBeenCalled();
  });

  it("uses configurable keyboard steps, repeats and commits once after all arrows or Alt are released", () => {
    const moved = vi.fn();
    const v = mount({ nodesMovable: true, selected: "a", nodeMoveStep: 3, nodeMoveLargeStep: 11, onNodeMove: moved }); v.canvas.focus();
    expect(v.key("keydown", "ArrowRight", { altKey: true }).defaultPrevented).toBe(true);
    v.key("keydown", "ArrowRight", { altKey: true, repeat: true });
    v.key("keydown", "ArrowDown", { altKey: true, shiftKey: true });
    expect(v.h().positionOf("a")).toEqual([-54, 11, 0]);
    expect(moved).not.toHaveBeenCalled();
    v.key("keyup", "ArrowDown", { altKey: true }); expect(moved).not.toHaveBeenCalled();
    v.key("keyup", "ArrowRight", { altKey: true });
    expect(moved).toHaveBeenCalledExactlyOnceWith("a", { x: -54, y: 11 }, { source: "user" });
    moved.mockClear();
    v.key("keydown", "ArrowLeft", { altKey: true }); v.key("keyup", "Alt"); v.key("keyup", "ArrowLeft");
    expect(moved).toHaveBeenCalledTimes(1);
  });

  it("does not intercept browser Alt navigation without focus and a permitted selection", () => {
    const v = mount({ nodesMovable: true, selected: "a" });
    expect(v.key("keydown", "ArrowLeft", { altKey: true }).defaultPrevented).toBe(false);
    v.canvas.focus(); v.render({ nodesMovable: false, selected: "a" });
    expect(v.key("keydown", "ArrowRight", { altKey: true }).defaultPrevented).toBe(false);
    v.render({ nodesMovable: true });
    expect(v.key("keydown", "ArrowLeft", { altKey: true }).defaultPrevented).toBe(false);
  });

  it("validates handle moves and defaults their source to api", () => {
    const moved = vi.fn();
    const v = mount({ nodesMovable: (n) => n.id === "a", onNodeMove: moved });
    for (const [id, x, y] of [["missing", 0, 0], ["b", 0, 0], ["a", Infinity, 0], ["a", 0, NaN]] as const)
      expect(v.h().moveNode(id, { x, y })).toBe(false);
    expect(moved).not.toHaveBeenCalled();
    act(() => { expect(v.h().moveNode("a", { x: 12, y: 34 })).toBe(true); }); v.frame();
    expect(v.h().positionOf("a")).toEqual([12, 34, 0]);
    expect(moved).toHaveBeenLastCalledWith("a", { x: 12, y: 34 }, { source: "api" });
    act(() => { v.h().moveNode("a", { x: 15, y: 35 }, { source: "agent" }); });
    expect(moved).toHaveBeenLastCalledWith("a", { x: 15, y: 35 }, { source: "agent" });
  });

  it("pins through stepping without auto-fit or mutation of application data", () => {
    const frozen = Object.freeze({ nodes: Object.freeze(data.nodes.map((n) => Object.freeze({ ...n }))), links: Object.freeze(data.links.map((l) => Object.freeze({ ...l }))) });
    const animated: GraphLayout = { animated: true, init: line, step(p) { p[0] += 1; p[3] += 1; return true; } };
    const v = mount({ nodesMovable: true, data: frozen as unknown as GraphData, layout: animated, reducedMotion: false });
    const camera = v.h().getCamera();
    act(() => { v.h().moveNode("a", { x: 20, y: 30 }); });
    for (let i = 0; i < 20; i++) v.frame();
    expect(v.h().positionOf("a")).toEqual([20, 30, 0]);
    expect(v.h().getCamera()).toEqual(camera);
    expect(frozen.nodes[0]).not.toHaveProperty("fixed");
  });

  it("preserves moves and an active drag across equivalent JSON data and inline layout wrappers/options", () => {
    const moved = vi.fn(); const v = mount({ nodesMovable: true, onNodeMove: moved, layout: { init: line } });
    const end = v.drag();
    v.render({ nodesMovable: true, onNodeMove: moved, data: structuredClone(data), layout: { init: line }, theme: { base: "dark" } });
    expect(v.h().positionOf("a")).toEqual([-40, -10, 0]);
    v.pointer("pointerup", end.x, end.y); expect(moved).toHaveBeenCalledTimes(1);
    v.render({ nodesMovable: true, data: structuredClone(data), layout: { init: line }, theme: { base: "dark" } });
    expect(v.h().positionOf("a")).toEqual([-40, -10, 0]);
  });

  it("preserves a move with the default preset across equal data copies", () => {
    const v = mount({ nodesMovable: true, layout: undefined });
    act(() => { v.h().moveNode("a", { x: 20, y: 30 }); });
    v.render({ nodesMovable: true, layout: undefined, data: structuredClone(data) });
    expect(v.h().positionOf("a")).toEqual([20, 30, 0]);
  });

  it("does not re-follow focus and cancel a drag on an equal-data render", () => {
    const moved = vi.fn(); const props = { nodesMovable: true, focused: "a", followFocused: true, onNodeMove: moved };
    const v = mount(props); const camera = v.h().getCamera(); const end = v.drag();
    v.render({ ...props, data: structuredClone(data) });
    expect(v.h().positionOf("a")).toEqual([-40, -10, 0]);
    expect(v.h().getCamera()).toEqual(camera);
    v.pointer("pointerup", end.x, end.y); expect(moved).toHaveBeenCalledTimes(1);
  });

  it("resets on changed data or a different layout function, with application positions winning", () => {
    const moved = vi.fn(); const v = mount({ nodesMovable: true, onNodeMove: moved });
    const end = v.drag();
    v.render({ nodesMovable: true, onNodeMove: moved, data: { nodes: [{ id: "b", fixed: true, x: 33, y: 44 }], links: [] } });
    v.pointer("pointerup", end.x, end.y); expect(moved).not.toHaveBeenCalled();
    expect(v.h().positionOf("a")).toBeNull(); expect(v.h().positionOf("b")).toEqual([33, 44, 0]);
    v.render({ nodesMovable: true });
    act(() => { v.h().moveNode("a", { x: 20, y: 30 }); });
    v.render({ nodesMovable: true, layout: (g, p) => line(g, p) });
    expect(v.h().positionOf("a")).toEqual([-60, 0, 0]);
  });

  it("restores a previous pin on cancellation and ignores a different pointer's cancel", () => {
    const moved = vi.fn(); const v = mount({ nodesMovable: true, onNodeMove: moved });
    act(() => { v.h().moveNode("a", { x: -30, y: 10 }); }); v.frame(); moved.mockClear();
    let end = v.drag(); v.key("keydown", "Escape"); v.pointer("pointerup", end.x, end.y);
    expect(v.h().positionOf("a")).toEqual([-30, 10, 0]);
    expect(moved).not.toHaveBeenCalled();
    end = v.drag(); v.pointer("pointercancel", 0, 0, "pen", 99); v.pointer("pointerup", end.x, end.y);
    expect(moved).toHaveBeenCalledExactlyOnceWith("a", { x: -10, y: 0 }, { source: "user" });
  });

  it("cancels a node move when a second pointer starts a pinch", () => {
    const moved = vi.fn(); const v = mount({ nodesMovable: true, onNodeMove: moved });
    const end = v.drag(40, -20, "touch");
    v.pointer("pointerdown", 300, 200, "touch", 2);
    v.pointer("pointermove", 330, 220, "touch", 2);
    v.pointer("pointerup", 330, 220, "touch", 2); v.pointer("pointerup", end.x, end.y, "touch");
    expect(v.h().positionOf("a")).toEqual([-60, 0, 0]);
    expect(moved).not.toHaveBeenCalled();
  });

  it("cancels when permission is withdrawn or the selected keyboard target changes", () => {
    const moved = vi.fn(); const v = mount({ nodesMovable: true, selected: "a", onNodeMove: moved });
    let end = v.drag(); v.render({ nodesMovable: false, selected: "a", onNodeMove: moved }); v.pointer("pointerup", end.x, end.y);
    expect(v.h().positionOf("a")).toEqual([-60, 0, 0]);
    v.render({ nodesMovable: true, selected: "a", onNodeMove: moved }); v.canvas.focus();
    v.key("keydown", "ArrowRight", { altKey: true });
    v.render({ nodesMovable: true, selected: "b", onNodeMove: moved }); v.key("keyup", "Alt");
    expect(v.h().positionOf("a")).toEqual([-60, 0, 0]); expect(moved).not.toHaveBeenCalled();
  });

  it("rechecks a live permission predicate before completing a move", () => {
    let allowed = true;
    const moved = vi.fn(); const v = mount({ nodesMovable: () => allowed, onNodeMove: moved });
    const end = v.drag(); allowed = false; v.pointer("pointerup", end.x, end.y);
    expect(v.h().positionOf("a")).toEqual([-60, 0, 0]);
    expect(moved).not.toHaveBeenCalled();
  });

  it("handles zero margins, oversize nodes, invalid step options and float overflow safely", () => {
    const moved = vi.fn(); const v = mount({ nodesMovable: true, selected: "a", nodeMoveMargin: 0, nodeMoveStep: NaN, nodeSize: () => 90, onNodeMove: moved });
    let end = v.drag(10000, -10000); v.pointer("pointerup", end.x, end.y);
    expect(v.h().screenPosition("a")).toMatchObject({ x: 220, y: 150, radius: 180 });
    expect(v.h().moveNode("a", { x: Number.MAX_VALUE, y: 0 })).toBe(false);
    v.canvas.focus(); const before = v.h().positionOf("a")![0];
    v.key("keydown", "ArrowLeft", { altKey: true }); v.key("keyup", "Alt");
    expect(v.h().positionOf("a")![0]).toBe(before - 10);
  });
});
