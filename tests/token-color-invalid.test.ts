// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveTokenColor } from "../src/token-color";

/** What a real 2D context does with fillStyle: a colour it cannot read leaves the last one in place. */
const READS: Record<string, [string, number[]]> = {
  "#000": ["#000000", [0, 0, 0, 255]],
  "#fff": ["#ffffff", [255, 255, 255, 255]],
  black: ["#000000", [0, 0, 0, 255]],
  white: ["#ffffff", [255, 255, 255, 255]],
  rebeccapurple: ["#663399", [102, 51, 153, 255]],
};

vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => {
  let current = READS["#000"]!;
  return {
    get fillStyle() {
      return current[0];
    },
    set fillStyle(value: string) {
      current = READS[value] ?? current;
    },
    clearRect() {},
    fillRect() {},
    getImageData: () => ({ data: current[1] }),
  };
}) as never);

afterEach(() => document.documentElement.removeAttribute("style"));

const surface = (value: string) => {
  document.documentElement.style.setProperty("--fancy-surface", value);
  return resolveTokenColor("var(--fancy-surface,#fafafa)");
};

describe("resolveTokenColor", () => {
  it("gives the fallback for a value that is not a colour, not black", () => {
    expect(surface("not-a-colour")).toBe("#fafafa");
    expect(surface("12px")).toBe("#fafafa");
  });

  it("still reads a named colour, black and white included", () => {
    expect(surface("rebeccapurple")).toBe("#663399");
    expect(surface("black")).toBe("#000000");
    expect(surface("white")).toBe("#ffffff");
  });
});
