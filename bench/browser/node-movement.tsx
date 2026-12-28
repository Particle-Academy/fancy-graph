import { createRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { GraphView, type GraphViewHandle, type GraphViewProps } from "../../src/react/GraphView";
import type { ChangeMeta } from "../../src/react/model";
import type { GraphData, IndexedGraph } from "../../src/types";
import type { GraphLayout } from "../../src/layout/contract";

const root = createRoot(document.getElementById("root")!);
const ref = createRef<GraphViewHandle>();
const initial: GraphData = { nodes: [{ id: "a", color: "#ff0000", size: 10 }, { id: "b", color: "#00ff00", size: 10 }], links: [{ source: "a", target: "b" }] };
let data = structuredClone(initial);
let options: Partial<GraphViewProps> = {};
let layouts = 0;
const moves: { id: string; position: { x: number; y: number }; meta: ChangeMeta }[] = [];
const keys: { key: string; prevented: boolean }[] = [];
const layout = (g: IndexedGraph, p: Float32Array) => { layouts++; g.nodes.forEach((_, i) => { p[i * 3] = i * 160 - 80; }); };
let currentLayout: GraphLayout = layout;
function render() {
  flushSync(() => root.render(<GraphView ref={ref} data={data} layout={currentLayout} reducedMotion width={640} height={400} followFocused={false} flyOnSelect={false} background="#111111" {...options}
    onNodeMove={(id, position, meta) => moves.push({ id, position, meta })} />));
  ref.current!.renderFrame();
}
document.addEventListener("keydown", (e) => keys.push({ key: e.key, prevented: e.defaultPrevented }));
const api = {
  reset(movable: boolean | "only-a" = true, extra: Partial<GraphViewProps> = {}) {
    data = structuredClone(initial);
    // An explicit new layout function resets local pins between controls.
    currentLayout = (g, p) => layout(g, p);
    options = { nodesMovable: movable === "only-a" ? (n) => n.id === "a" : movable, ...extra };
    render();
    ref.current!.setCamera({ x: 0, y: 0, zoom: 1.5 }, { instant: true });
    ref.current!.renderFrame(); moves.length = 0; keys.length = 0;
  },
  configure(extra: Partial<GraphViewProps>) { options = { ...options, ...extra }; render(); },
  equal() { data = structuredClone(data); options = { ...options, layout: { init: layout }, theme: { base: "dark" } }; render(); },
  equalAgain() { data = structuredClone(data); options = { ...options, layout: { init: layout }, theme: { base: "dark" } }; render(); },
  remove() { data = { nodes: [initial.nodes[1]], links: [] }; render(); },
  read() {
    const h = ref.current!; h.renderFrame();
    const canvas = document.querySelector("canvas")!;
    const copy = document.createElement("canvas"); copy.width = canvas.width; copy.height = canvas.height;
    const ctx = copy.getContext("2d", { willReadFrequently: true })!; ctx.drawImage(canvas, 0, 0);
    const p = h.screenPosition("a");
    return { position: h.positionOf("a"), screen: p, b: h.screenPosition("b"), camera: h.getCamera(), state: h.getState(), moves: [...moves], keys: [...keys], layouts,
      pixel: p ? [...ctx.getImageData(Math.round(p.x), Math.round(p.y), 1, 1).data] : null };
  },
  move(x: number, y: number, source?: "agent" | "api") { return ref.current!.moveNode("a", { x, y }, { source }); },
  destroy() { flushSync(() => root.unmount()); },
};
Object.assign(window, { nodeMovement: api });
