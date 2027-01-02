import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Comments out, so a rule's note isn't read as part of its selector.
const css = readFileSync(join(__dirname, "schedule-card.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Each rule in order: its selectors and its declarations. */
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
  selectors: match[1]!.split(",").map((part) => part.trim()),
  body: match[2]!,
}));

describe("Schedule's styles", () => {
  it("keeps an event day's band when the day is also a shift day or today", () => {
    const band = rules.findIndex((rule) => rule.selectors.includes(".sched-mini-days .is-band"));
    expect(band).toBeGreaterThan(-1);
    const markersAfter = rules
      .slice(band + 1)
      .filter((rule) => rule.selectors.some((selector) => /^\.sched-mini-days \.is-/.test(selector)));
    expect(markersAfter.length).toBeGreaterThan(0);
    for (const rule of markersAfter) expect(rule.body).not.toMatch(/(^|[\s;])background(-image)?\s*:/);
  });

  it("lets a floating card scroll when it is taller than the window", () => {
    const float = rules.find((rule) => rule.selectors.includes(".sched-float"))!.body;
    expect(float).toMatch(/max-height:\s*calc\(100vh - 16px\)/);
    expect(float).toMatch(/overflow-y:\s*auto/);
  });
});
