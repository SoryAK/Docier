import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PublicationSettingsPanel } from "./HomeSettingsPanels";
import { stubBrowser, useRealApp } from "./test/app-fetch";

let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
});
afterEach(() => {
  cleanup();
  server.close();
});

const sections = async () =>
  ((await (await fetch("/api/work-map/settings")).json()) as { settings: { sections: string[] } }).settings.sections;

describe("the page's sections", () => {
  it("lists Impact stories as on, turns it off, and saves", async () => {
    const user = userEvent.setup();
    render(<PublicationSettingsPanel />);
    const stories = await screen.findByRole("switch", { name: "Impact stories" });
    expect((stories as HTMLInputElement).checked).toBe(true);
    await user.click(stories);
    expect((stories as HTMLInputElement).checked).toBe(false);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Publication settings saved.");
    expect(await sections()).not.toContain("stories");
  });
});
