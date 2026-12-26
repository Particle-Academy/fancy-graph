import { describe, expect, it } from "vitest";

/**
 * The graph's chrome reads the kit's `--fancy-*` tokens (GRAPH_THEME_TOKENS, held
 * by theme-tokens.test.ts). This holds what is left: every hex colour in src/
 * outside a `var(--token,fallback)`, with why it stays. The count is exact, so a
 * new literal fails here and a removed one has to be taken off the list.
 */
const FIXED: Record<string, [count: number, why: string]> = {
  "color.ts": [11, "the node-type palette, and the grey of a node with no type"],
  "theme.ts": [10, "the light theme's node-type palette"],
  "token-color.ts": [2, "sentinels that tell a valid colour from an invalid one; never drawn"],
  "three/GraphScene.tsx": [1, "the Stage's clear colour until the theme's background replaces it on mount"],
};

const SOURCES = import.meta.glob("../src/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true });

describe("fixed colours", () => {
  it("are only the known data colours", () => {
    expect(Object.keys(SOURCES)).toContain("../src/theme.ts");
    const found: Record<string, number> = {};
    for (const [path, source] of Object.entries(SOURCES)) {
      const text = String(source)
        .replace(/\/\*[\s\S]*?\*\//g, " ")
        .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1")
        .replace(/var\(\s*--[\w-]+\s*,[^()]*\)/g, "");
      const count = (text.match(/(?<![\w&#])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?!\w)/g) ?? []).length;
      if (count) found[path.replace("../src/", "")] = count;
    }
    expect(found).toEqual(Object.fromEntries(Object.entries(FIXED).map(([file, [count]]) => [file, count])));
  });
});
