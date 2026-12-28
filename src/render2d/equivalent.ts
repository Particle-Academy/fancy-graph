import type { GraphNode, IndexedGraph } from "../types";

/** Plain values and shared function identities only; never execute getters or
 * compare function source (equal source can close over different values). */
export function equivalent(a: unknown, b: unknown): boolean {
  const pending: [unknown, unknown][] = [[a, b]];
  const seen = new WeakMap<object, WeakSet<object>>();
  while (pending.length) {
    const [x, y] = pending.pop()!;
    if (Object.is(x, y)) continue;
    if (!x || !y || typeof x !== "object" || typeof y !== "object") return false;
    const proto = Object.getPrototypeOf(x);
    if (proto !== Object.getPrototypeOf(y) || (!Array.isArray(x) && proto !== Object.prototype && proto !== null)) return false;
    if (seen.get(x)?.has(y)) continue;
    if (!seen.has(x)) seen.set(x, new WeakSet());
    seen.get(x)!.add(y);
    const dx = Object.getOwnPropertyDescriptors(x), dy = Object.getOwnPropertyDescriptors(y);
    const keys = Reflect.ownKeys(dx);
    if (keys.length !== Reflect.ownKeys(dy).length) return false;
    for (const key of keys) {
      const left = dx[key as string], right = dy[key as string];
      if (!right || left.get !== right.get || left.set !== right.set || ("value" in left) !== ("value" in right)) return false;
      pending.push([left.value, right.value]);
    }
  }
  return true;
}

/** Compare the validated input, not derived indices or object identity. */
export function equivalentGraph(a: IndexedGraph, b: IndexedGraph): boolean {
  return a === b || (equivalent(a.nodes, b.nodes) && equivalent(a.links.map((l) => l.link), b.links.map((l) => l.link)));
}

function withoutPosition(node: GraphNode): object {
  const descriptors = Object.getOwnPropertyDescriptors(node);
  delete descriptors.fixed;
  delete descriptors.x;
  delete descriptors.y;
  return Object.defineProperties(Object.create(null), descriptors);
}

/** An app may acknowledge local pins without restarting a live layout. Every
 * other change, including removing fixed, remains a graph replacement. Read
 * descriptors so comparison never invokes an application getter. */
export function confirmsGraphPins(a: IndexedGraph, b: IndexedGraph, pins: ReadonlyMap<string, { x: number; y: number }>): boolean {
  if (equivalentGraph(a, b)) return true;
  if (a.nodes.length !== b.nodes.length || !equivalent(a.links.map((l) => l.link), b.links.map((l) => l.link))) return false;
  for (let i = 0; i < a.nodes.length; i++) {
    const previous = a.nodes[i], next = b.nodes[i];
    if (equivalent(previous, next)) continue;
    const previousFields = Object.getOwnPropertyDescriptors(previous);
    const id: unknown = previousFields.id?.value;
    const fields = Object.getOwnPropertyDescriptors(next);
    const x: unknown = fields.x?.value, y: unknown = fields.y?.value;
    const pin = typeof id === "string" ? pins.get(id) : undefined;
    if (!pin || fields.id?.value !== id || fields.fixed?.value !== true || typeof x !== "number" || typeof y !== "number" ||
      !Number.isFinite(x) || !Number.isFinite(y) || Math.fround(x) !== pin.x || Math.fround(y) !== pin.y ||
      Object.getPrototypeOf(previous) !== Object.getPrototypeOf(next) || !equivalent(withoutPosition(previous), withoutPosition(next))) return false;
  }
  return true;
}
