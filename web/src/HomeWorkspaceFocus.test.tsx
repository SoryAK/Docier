import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Comments out, so a rule's note isn't read as part of its selector.
const css = readFileSync(join(__dirname, "home-workspace.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Every declaration block whose selector list names `selector`. */
function blocksFor(selector: string): string[] {
  const blocks: string[] = [];
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1]!.split(",").map((part) => part.trim());
    if (selectors.includes(selector)) blocks.push(match[2]!);
  }
  return blocks;
}

describe("A filled bottom panel", () => {
  it("takes the columns out of the page, not only what is in them", () => {
    expect(blocksFor(".home-ws-cols[hidden]").some((block) => /display:\s*none/.test(block))).toBe(true);
  });
});

describe("Next steps menu focus", () => {
  it("keeps a contrasting outline on a focused menu item, not only a faint background", () => {
    const blocks = blocksFor(".home-ws-step-menu button:focus-visible");
    expect(blocks.length).toBeGreaterThan(0);
    expect(blocks.some((block) => /outline:\s*none/.test(block))).toBe(false);
    expect(blocks.some((block) => /outline:\s*2px solid #2d5e91/.test(block))).toBe(true);
  });
});

describe("Four columns", () => {
  it("stack below 984px, the least four 240px columns and their gaps need", () => {
    expect(css).toMatch(/@container \(max-width: 984px\)\s*\{[\s\S]*?\.home-ws-cols\.is-four\s*\{[^}]*flex-direction:\s*column/);
  });

  it("let the main column fit its panels too once they stack, not keep the side width as a height", () => {
    const blocks = blocksFor(".home-ws-cols.is-four > .home-ws-col.is-wide");
    expect(blocks.some((block) => /flex:\s*1 1 auto/.test(block))).toBe(true);
  });
});
