// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { DARK_THEME, GRAPH_THEME_TOKENS, LIGHT_THEME, resolveTheme } from "../src/core";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("graph theme kit tokens", () => {
  it("keeps the built-in chrome colours as the token fallbacks", () => {
    expect(LIGHT_THEME).toMatchObject({
      background: "#f8fafc",
      link: "#64748b",
      label: "#0f172a",
      labelHalo: "#ffffff",
      focus: "#2563eb",
      selection: "#0f172a",
    });
    expect(DARK_THEME).toMatchObject({
      background: "#0b1020",
      link: "#94a3b8",
      label: "#e8eef5",
      labelHalo: "#000000",
      focus: "#60a5fa",
      selection: "#f8fafc",
    });
  });

  it("writes every chrome colour as a --fancy-* token", () => {
    for (const mode of ["light", "dark"] as const) {
      for (const spec of Object.values(GRAPH_THEME_TOKENS[mode])) {
        expect(spec).toMatch(/^var\(--fancy-[a-z-]+,#[0-9a-f]{6}\)$/);
      }
    }
  });

  it("resolves to the built-in theme when no token is set", () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const t = resolveTheme("light", el);
    expect(t.background).toBe(LIGHT_THEME.background);
    expect(t.label).toBe(LIGHT_THEME.label);
  });

  it("follows a kit token set by the host", () => {
    const host = document.createElement("div");
    host.style.setProperty("--fancy-text", "#112233");
    host.style.setProperty("--fancy-surface-muted-dark", "#010203");
    const el = document.createElement("div");
    host.appendChild(el);
    document.body.appendChild(host);
    expect(resolveTheme("light", el).label).toBe("#112233");
    expect(resolveTheme("light", el).selection).toBe("#112233");
    expect(resolveTheme("dark", el).background).toBe("#010203");
  });

  it("lets --fancy-graph-* and the prop win over a kit token", () => {
    const host = document.createElement("div");
    host.style.setProperty("--fancy-text", "#112233");
    host.style.setProperty("--fancy-graph-label", "#445566");
    const el = document.createElement("div");
    host.appendChild(el);
    document.body.appendChild(host);
    expect(resolveTheme("light", el).label).toBe("#445566");
    expect(resolveTheme({ base: "light", label: "#778899" }, el).label).toBe("#778899");
  });
});
