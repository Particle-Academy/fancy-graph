import { describe, expect, it } from "vitest";
import { tokenFallback, tokenName } from "../src/token-color";

describe("token spec parsing", () => {
  it("splits a spec into its token and fallback", () => {
    expect(tokenName("var(--fancy-surface-dark,#09090b)")).toBe("--fancy-surface-dark");
    expect(tokenFallback("var(--fancy-surface-dark,#09090b)")).toBe("#09090b");
    expect(tokenFallback("  var( --fancy-text , #0f172a )  ")).toBe("#0f172a");
    expect(tokenName("  var( --fancy-text , #0f172a )  ")).toBe("--fancy-text");
  });

  it("passes a plain or malformed value through", () => {
    expect(tokenName("#ffffff")).toBeNull();
    expect(tokenFallback("#ffffff")).toBe("#ffffff");
    expect(tokenName("var(--fancy-text)")).toBeNull();
    expect(tokenName("var(fancy-text,#fff)")).toBeNull();
    expect(tokenName("var(--fancy-text,)")).toBeNull();
    expect(tokenName("var(--x,rgb(1,2,3))")).toBeNull();
  });

  // CodeQL js/polynomial-redos: the old single regex backtracked on a space run
  // that trim() cannot remove (a non-space after it). Measured on the old code:
  // 1,000 spaces took 0.6 s, 5,000 took 78 s.
  it("stays linear on hostile input", () => {
    const run = " ".repeat(2_000);
    const hostile = ["var(---," + run + "x", "var(---," + run + "x)y", "var(---,(" + run + "x", "var(" + run + "--x"];
    const start = performance.now();
    for (const s of hostile) {
      expect(tokenName(s)).toBeNull();
      expect(tokenFallback(s)).toBe(s);
    }
    expect(performance.now() - start).toBeLessThan(250);
  });
});
