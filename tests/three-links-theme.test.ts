import * as THREE from "@particle-academy/fancy-3d-three/three";
import { describe, expect, it } from "vitest";
import { parseColor } from "../src/color";
import { normalizeGraph, type GraphCluster } from "../src/core";
import { DARK_THEME, LIGHT_THEME } from "../src/theme";
import { linkLayer3D, type LayerFrame3D } from "../src/three/index";

/**
 * The 3D links on the light theme. The link shader used to write alpha 0, so
 * "premultiplied" blending (One, OneMinusSrcAlpha) became purely additive and
 * a link over the light background (#f8fafc) clipped to white. These tests run
 * the material's real blend factors over a background, per channel, the way
 * WebGL composites them (three's WebGLState.setBlending), with the fragment
 * output read from the shader the material carries.
 */

const graph = normalizeGraph({
  nodes: [{ id: "a" }, { id: "b" }, { id: "c" }],
  links: [{ source: "a", target: "b" }, { source: "b", target: "c" }],
});

type Rgb = [number, number, number];
const themeOf = (t: typeof LIGHT_THEME) => ({ mode: t.mode, background: parseColor(t.background), link: parseColor(t.link) });

function frame(over: Partial<LayerFrame3D> = {}): LayerFrame3D {
  const n = graph.nodes.length;
  return {
    graph,
    positions: new Float32Array([0, 0, 0, 10, 0, 0, 20, 0, 0]),
    order: new Uint32Array([2, 0, 1]),
    states: new Uint8Array(n),
    linkStates: new Uint8Array(graph.links.length),
    sizes: new Float32Array([1, 2, 3]),
    // Pale node colours: the light-theme worst case.
    colors: new Float32Array(n * 3).fill(0.9),
    clusters: [],
    time: 1,
    dt: 0.016,
    width: 800,
    height: 600,
    pixelRatio: 1,
    camera: new THREE.PerspectiveCamera(),
    meta: null,
    focus: -1,
    focused: -1,
    selected: -1,
    hovered: -1,
    matches: null,
    linkVisibility: "all",
    ...over,
  };
}

const ctx = () => ({ group: new THREE.Group(), renderOrder: 2, graph, meta: null, clusters: [] as GraphCluster[], camera: new THREE.PerspectiveCamera(), colors: new Float32Array(graph.nodes.length * 3) });

function mounted(opts: Parameters<typeof linkLayer3D>[0] = {}) {
  const c = ctx();
  const layer = linkLayer3D(opts);
  layer.mount(c);
  const lines = c.group.children[0] as THREE.LineSegments;
  return { layer, lines, mat: lines.material as THREE.RawShaderMaterial };
}

/** The first vertex the layer wrote: its rgb and alpha. */
function firstVertex(lines: THREE.LineSegments): { rgb: Rgb; a: number } {
  const d = (lines.geometry.getAttribute("aColor") as THREE.InterleavedBufferAttribute).data.array as Float32Array;
  return { rgb: [d[3], d[4], d[5]], a: d[6] };
}

/** The fragment output `o = vec4(<rgb>, <alpha>)` of the line shader, evaluated for one vertex colour. */
function fragmentOut(fs: string, rgb: Rgb, a: number): { rgb: Rgb; a: number } {
  const m = /o\s*=\s*vec4\(\s*vColor\.rgb\s*\*\s*vColor\.a\s*,\s*([^)]+?)\s*\)\s*;/.exec(fs);
  if (!m) throw new Error(`unrecognised link fragment shader: ${fs}`);
  const alphaExpr = m[1];
  const outA = alphaExpr === "vColor.a" ? a : Number.parseFloat(alphaExpr);
  if (Number.isNaN(outA)) throw new Error(`unrecognised alpha term: ${alphaExpr}`);
  return { rgb: [rgb[0] * a, rgb[1] * a, rgb[2] * a], a: outA };
}

/** Source and destination rgb factors, as three's WebGLState sets them. */
function factors(m: THREE.Material, srcA: number): [number, number] {
  const f = (k: number) => {
    if (k === THREE.OneFactor) return 1;
    if (k === THREE.ZeroFactor) return 0;
    if (k === THREE.SrcAlphaFactor) return srcA;
    if (k === THREE.OneMinusSrcAlphaFactor) return 1 - srcA;
    throw new Error(`factor ${k} not modelled`);
  };
  if (m.blending === THREE.CustomBlending) return [f(m.blendSrc), f(m.blendDst)];
  if (m.blending === THREE.AdditiveBlending) return m.premultipliedAlpha ? [1, 1] : [srcA, 1];
  if (m.blending === THREE.NormalBlending) return m.premultipliedAlpha ? [1, 1 - srcA] : [srcA, 1 - srcA];
  throw new Error(`blending ${m.blending} not modelled`);
}

/** One link fragment composited over `bg`, clamped like an 8-bit framebuffer. */
function composite(mat: THREE.RawShaderMaterial, lines: THREE.LineSegments, bg: Rgb): Rgb {
  const v = firstVertex(lines);
  const o = fragmentOut(mat.fragmentShader, v.rgb, v.a);
  const [s, d] = factors(mat, o.a);
  return [0, 1, 2].map((i) => Math.min(1, Math.max(0, o.rgb[i] * s + bg[i] * d))) as Rgb;
}

describe("3D links over the light theme", () => {
  it("the fragment carries the link's alpha (premultiplied output: rgb * a, a)", () => {
    const { mat } = mounted();
    const out = fragmentOut(mat.fragmentShader, [0.4, 0.5, 0.6], 0.22);
    expect(out.a).toBeCloseTo(0.22, 6);
    expect(out.rgb[0]).toBeCloseTo(0.4 * 0.22, 6);
  });

  it("a normal link over #f8fafc is drawn visibly darker than the background, never clipped to white", () => {
    const { layer, lines, mat } = mounted();
    layer.update(frame({ theme: themeOf(LIGHT_THEME) }));
    const bg = parseColor(LIGHT_THEME.background);
    const px = composite(mat, lines, bg);
    for (let i = 0; i < 3; i++) expect(px[i]).toBeLessThan(bg[i] - 0.05);
  });

  it("defaults the link colour to theme.link on the light theme, as the 2D view does", () => {
    const { layer, lines } = mounted();
    layer.update(frame({ theme: themeOf(LIGHT_THEME) }));
    const link = parseColor(LIGHT_THEME.link);
    const v = firstVertex(lines).rgb;
    for (let i = 0; i < 3; i++) expect(v[i]).toBeCloseTo(link[i], 5);
  });

  it("composites as normal premultiplied 'over' on the light theme", () => {
    const { layer, mat } = mounted();
    layer.update(frame({ theme: themeOf(LIGHT_THEME) }));
    expect(factors(mat, 0.22)).toEqual([1, 1 - 0.22]);
  });

  it("an explicit color still wins on the light theme", () => {
    const { layer, lines } = mounted({ color: () => [1, 0, 0] });
    layer.update(frame({ theme: themeOf(LIGHT_THEME) }));
    expect(firstVertex(lines).rgb).toEqual([1, 0, 0]);
  });
});

describe("3D links over the dark theme keep the additive glow", () => {
  it("adds rgb * a onto the background, exactly as before, in the endpoint node colours", () => {
    const { layer, lines, mat } = mounted();
    layer.update(frame({ theme: themeOf(DARK_THEME), colors: new Float32Array(9).fill(0.5) }));
    expect(firstVertex(lines).rgb).toEqual([0.5, 0.5, 0.5]);
    const bg = parseColor(DARK_THEME.background);
    const px = composite(mat, lines, bg);
    for (let i = 0; i < 3; i++) expect(px[i]).toBeCloseTo(bg[i] + 0.5 * 0.22, 5);
  });

  it("with no theme in the frame (a custom engine), keeps the old additive look", () => {
    const { layer, lines, mat } = mounted();
    layer.update(frame({ colors: new Float32Array(9).fill(0.5) }));
    expect(firstVertex(lines).rgb).toEqual([0.5, 0.5, 0.5]);
    const bg: Rgb = [0.1, 0.1, 0.1];
    const px = composite(mat, lines, bg);
    for (let i = 0; i < 3; i++) expect(px[i]).toBeCloseTo(0.1 + 0.5 * 0.22, 5);
  });

  it("follows a theme switch on the same mounted layer", () => {
    const { layer, mat } = mounted();
    layer.update(frame({ theme: themeOf(DARK_THEME) }));
    expect(factors(mat, 0.22)).toEqual([1, 1]);
    layer.update(frame({ theme: themeOf(LIGHT_THEME) }));
    expect(factors(mat, 0.22)).toEqual([1, 1 - 0.22]);
    layer.update(frame({ theme: themeOf(DARK_THEME) }));
    expect(factors(mat, 0.22)).toEqual([1, 1]);
  });

  it("an explicit blending option is honoured whatever the theme", () => {
    const pm = mounted({ blending: "premultiplied" });
    pm.layer.update(frame({ theme: themeOf(DARK_THEME) }));
    expect(factors(pm.mat, 0.22)).toEqual([1, 1 - 0.22]);
    const add = mounted({ blending: "additive" });
    add.layer.update(frame({ theme: themeOf(LIGHT_THEME) }));
    expect(add.mat.blending).toBe(THREE.AdditiveBlending);
    // Additive over premultiplied output is (One, One): visible, unlike the old alpha-0 shader under SrcAlpha.
    expect(factors(add.mat, 0.22)).toEqual([1, 1]);
  });
});
