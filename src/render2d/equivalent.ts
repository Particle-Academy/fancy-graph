import type { IndexedGraph } from "../types";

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
