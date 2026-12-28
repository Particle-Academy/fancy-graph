import { describe, expect, it, vi } from "vitest";
import { equivalent, equivalentGraph } from "../src/render2d/equivalent";
import { normalizeGraph } from "../src/graph";
import { resolveLimits } from "../src/limits";

describe("safe movement reset comparisons", () => {
  it("allows a zero drag gap through limits as well as through the direct prop", () => {
    expect(resolveLimits({ nodeMoveMargin: 0 }).nodeMoveMargin).toBe(0);
  });
  it("compares plain values independently of property order, keeping array order", () => {
    expect(equivalent({ a: 1, b: [2, 3] }, { b: [2, 3], a: 1 })).toBe(true);
    expect(equivalent([2, 3], [3, 2])).toBe(false);
    expect(equivalent({ a: undefined }, {})).toBe(false);
    expect(equivalent(new Date(0), new Date(0))).toBe(false);
  });
  it("never equates different function closures by their source text", () => {
    const factory = (n: number) => () => n;
    const a = factory(1), b = factory(2);
    expect(a.toString()).toBe(b.toString());
    expect(equivalent({ init: a }, { init: b })).toBe(false);
    expect(equivalent({ init: a, meta: { value: 1 } }, { init: a, meta: { value: 1 } })).toBe(true);
  });
  it("does not run getters and safely visits a cycle only once", () => {
    const get = vi.fn(() => { throw new Error("must not run"); });
    expect(equivalent(Object.defineProperty({}, "x", { get }), Object.defineProperty({}, "x", { get }))).toBe(true);
    expect(get).not.toHaveBeenCalled();
    const a: { next?: unknown } = {}, b: { next?: unknown } = {};
    a.next = a; b.next = b;
    expect(equivalent(a, b)).toBe(true);
  });
  it("compares validated node/link content, including application coordinates", () => {
    const input = { nodes: [{ id: "a", x: 1 }, { id: "b" }], links: [{ source: "a", target: "b" }] };
    const a = normalizeGraph(input);
    expect(equivalentGraph(a, normalizeGraph(structuredClone(input)))).toBe(true);
    expect(equivalentGraph(a, normalizeGraph({ ...input, nodes: [...input.nodes].reverse() }))).toBe(false);
    expect(equivalentGraph(a, normalizeGraph({ ...input, nodes: [{ id: "a", x: 2 }, input.nodes[1]] }))).toBe(false);
  });
});
