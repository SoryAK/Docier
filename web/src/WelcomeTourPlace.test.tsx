import { describe, expect, it } from "vitest";
import { cardPlace } from "./WelcomeTour";

describe("where a tour card sits", () => {
  it("stays as wide as a menu item it sits under, so it doesn't cover the page beside the menu", () => {
    const menuItem = { top: 100, left: 13, width: 262, height: 32 };
    const place = cardPlace(menuItem, 160, 1200, 800);
    expect(place.left + place.width).toBeLessThanOrEqual(menuItem.left + menuItem.width + 8);
  });

  it("keeps its full width under something wide", () => {
    const card = { top: 50, left: 280, width: 600, height: 300 };
    expect(cardPlace(card, 160, 1200, 800).width).toBe(320);
  });
});
