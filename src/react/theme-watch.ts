import { useLayoutEffect, useRef, useState } from "react";
import { assignTypeColors, resolveTheme, type GraphThemeInput } from "../theme";

/**
 * Calls `onChange` whenever the theme in scope at `el` may have changed: a class,
 * style or theme attribute on it or an ancestor, a stylesheet added, edited or
 * loaded, or the system's colour preference. It only says "look"; the caller compares.
 */
export function watchTheme(el: Element | null, onChange: () => void): () => void {
  const stops: (() => void)[] = [];
  if (el && typeof MutationObserver !== "undefined") {
    const observer = new MutationObserver(onChange);
    for (let e: Element | null = el; e; e = e.parentElement) {
      observer.observe(e, { attributes: true, attributeFilter: ["class", "style", "data-theme", "data-fancy-theme"] });
    }
    const { head } = el.ownerDocument;
    observer.observe(head, { childList: true, subtree: true, characterData: true });
    // A stylesheet <link> applies when it loads, not when it is added.
    head.addEventListener("load", onChange, true);
    stops.push(() => {
      observer.disconnect();
      head.removeEventListener("load", onChange, true);
    });
  }
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener?.("change", onChange);
    stops.push(() => mq.removeEventListener?.("change", onChange));
  }
  return () => stops.forEach((stop) => stop());
}

/**
 * A number that grows each time the page changes the theme a view would draw
 * with, so the view can redraw its options. `getElement` returns the element the
 * theme is read at: never the view's own root, whose variables the view sets.
 */
export function useThemeRevision(
  input: GraphThemeInput | undefined,
  nodes: readonly { group?: string }[],
  getElement: () => Element | null,
  scope?: unknown,
): number {
  const [revision, setRevision] = useState(0);
  const latest = useRef({ input, nodes, getElement });
  latest.current = { input, nodes, getElement };
  const inputKey = JSON.stringify(input ?? "auto");
  useLayoutEffect(() => {
    const el = latest.current.getElement();
    let seenNodes: readonly { group?: string }[] | null = null;
    let groups = new Set<string | undefined>();
    const signature = () => {
      const { input: i, nodes: n } = latest.current;
      if (n !== seenNodes) {
        seenNodes = n;
        groups = new Set(n.map((node) => node.group));
      }
      const theme = resolveTheme(i, el);
      return JSON.stringify([theme, [...assignTypeColors(theme, groups, el)]]);
    };
    let drawn = signature();
    return watchTheme(el, () => {
      const next = signature();
      if (next === drawn) return;
      drawn = next;
      setRevision((r) => r + 1);
    });
  }, [inputKey, scope]);
  return revision;
}
