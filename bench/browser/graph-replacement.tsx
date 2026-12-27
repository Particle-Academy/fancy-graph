import { createRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { GraphView, type GraphViewHandle } from "../../src/react/GraphView";
import { GraphView3D, type GraphScene3DHandle } from "../../src/three/GraphScene";
import type { GraphData, IndexedGraph } from "../../src/types";

const host = document.getElementById("root")!;
const root = createRoot(host);
const two = createRef<GraphViewHandle>();
const three = createRef<GraphScene3DHandle>();
let mode: "2d" | "3d" = "2d";
let data: GraphData = { nodes: [], links: [] };
let layouts = 0;
const layout = (g: IndexedGraph, out: Float32Array) => {
  layouts++;
  g.nodes.forEach((_, i) => { out[i * 3] = (i - (g.nodes.length - 1) / 2) * 110; });
};
const handle = () => mode === "2d" ? two.current : three.current;
function render() {
  flushSync(() => root.render(mode === "2d"
    ? <GraphView ref={two} data={data} layout={layout} reducedMotion width={640} height={400} flyOnSelect={false} followFocused={false} layers={{ labels: false }} background="#111111" />
    : <GraphView3D ref={three} data={data} layout={layout} reducedMotion flyOnSelect={false} followFocused={false} layers={{ labels: false }} clearColor="#111111" style={{ width: 640, height: 400 }} />));
}

const api = {
  mount(kind: "2d" | "3d", next: GraphData) { mode = kind; data = next; render(); },
  ready() { return !!handle()?.screenPosition(data.nodes[0].id); },
  update(next: GraphData) { data = next; render(); },
  pinCamera() {
    if (mode === "2d") two.current!.setCamera({ x: 0, y: 0, zoom: 1 }, { instant: true });
    else three.current!.setCamera({ target: [0, 0, 0], distance: 250, yaw: 0, pitch: 0 });
  },
  read() {
    const h = handle()!;
    // WebGL's default drawing buffer is not preserved: read synchronously in
    // the same task as the real renderer, before the browser composites it.
    h.renderFrame();
    const canvas = host.querySelector("canvas")!;
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(canvas, 0, 0);
    const image = ctx.getImageData(0, 0, copy.width, copy.height);
    const pixel = (x: number, y: number) => {
      const px = Math.round(x * canvas.width / canvas.clientWidth);
      const py = Math.round(y * canvas.height / canvas.clientHeight);
      const index = (py * image.width + px) * 4;
      return [...image.data.slice(index, index + 4)];
    };
    return {
      layouts, camera: h.getCamera(), nodes: data.nodes.map((n) => {
        const p = h.screenPosition(n.id)!;
        return { id: n.id, ...p, center: pixel(p.x, p.y), inside: pixel(p.x + p.radius * 0.5, p.y), outside: pixel(p.x + p.radius * 1.7 + 5, p.y) };
      }),
    };
  },
  unchanged() { render(); },
  destroy() { flushSync(() => root.unmount()); },
};
Object.assign(window, { graphReplacement: api });
