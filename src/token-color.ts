/**
 * Kit theme tokens for an engine that cannot read CSS.
 *
 * The graph paints onto a canvas, so it takes colours as values, not as CSS, and a
 * `var(--fancy-…)` means nothing to it. A colour here is written the way the
 * kit's DOM components write theirs, `var(--fancy-surface-dark,#09090b)`, and
 * resolved to a plain colour at mount:
 *
 *  - {@link tokenFallback} gives the fallback (`#09090b`), with no DOM. That is
 *    what renders when the host sets nothing, so a static default built from it
 *    is byte-identical to the old literal.
 *  - {@link resolveTokenColor} reads the token from an element's computed style
 *    and returns the host's value when one is set, else the fallback.
 *
 * Only a value that is not a hex colour is normalised, through a 1x1 canvas,
 * because a token may hold `oklch(…)` or a named colour and the engine wants
 * hex. An invalid value, or any such value with no canvas (SSR, jsdom), falls
 * back rather than guessing.
 */

const NAME = /^--[\w-]+$/;
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/**
 * Split `var(--name, fallback)` into its parts, or null. Parsed by hand, not by
 * one regex: a pattern with optional whitespace on both sides of a lazy group
 * backtracks polynomially on long runs of spaces, and a spec can come from a
 * consumer. Every step here is linear.
 */
function parseSpec(spec: string): { name: string; fallback: string } | null {
  const s = spec.trim();
  if (!s.startsWith("var(") || !s.endsWith(")")) return null;
  const inner = s.slice(4, -1);
  const comma = inner.indexOf(",");
  if (comma < 0) return null;
  const name = inner.slice(0, comma).trim();
  const fallback = inner.slice(comma + 1).trim();
  if (!NAME.test(name) || !fallback || fallback.includes(")")) return null;
  return { name, fallback };
}

/** The fallback of a `var(--token,fallback)` spec, or the value itself. */
export function tokenFallback(spec: string): string {
  return parseSpec(spec)?.fallback ?? spec;
}

/** The custom property a spec reads, or null for a plain colour. */
export function tokenName(spec: string): string | null {
  return parseSpec(spec)?.name ?? null;
}

let probe: CanvasRenderingContext2D | null | undefined;

function toHex(value: string): string | null {
  if (HEX.test(value)) return value;
  if (probe === undefined) {
    try {
      probe = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d", { willReadFrequently: true }) : null;
    } catch {
      probe = null;
    }
  }
  if (!probe) return null;
  // An invalid value leaves fillStyle alone, so it shows as two different answers.
  probe.fillStyle = "#000";
  probe.fillStyle = value;
  const first = probe.fillStyle;
  probe.fillStyle = "#fff";
  probe.fillStyle = value;
  if (probe.fillStyle !== first) return null;
  probe.clearRect(0, 0, 1, 1);
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  return `#${hex(r!)}${hex(g!)}${hex(b!)}${a === 255 ? "" : hex(a!)}`;
}

/** Resolve a spec against `el`'s computed style: the host's value, else the fallback. */
export function resolveTokenColor(spec: string, el?: Element | null): string {
  const name = tokenName(spec);
  const fallback = tokenFallback(spec);
  if (!name || typeof getComputedStyle !== "function") return fallback;
  const target = el ?? (typeof document !== "undefined" ? document.documentElement : null);
  if (!target) return fallback;
  const set = getComputedStyle(target).getPropertyValue(name).trim();
  if (!set) return fallback;
  return toHex(set) ?? fallback;
}

/** Map every value of a spec table through {@link tokenFallback} (no DOM). */
export function fallbackTable<T extends Record<string, string>>(table: T): T {
  return Object.fromEntries(Object.entries(table).map(([k, v]) => [k, tokenFallback(v)])) as T;
}

/** Map every value of a spec table through {@link resolveTokenColor}. */
export function resolveTable<T extends Record<string, string>>(table: T, el?: Element | null): T {
  return Object.fromEntries(Object.entries(table).map(([k, v]) => [k, resolveTokenColor(v, el)])) as T;
}
