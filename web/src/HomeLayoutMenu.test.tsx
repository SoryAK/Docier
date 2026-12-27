import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CareerFile } from "@core/career-file";
import { Home } from "./Home";
import { send } from "./test/career-page";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { fakeCanvas } from "./test/canvas";

let server: ReturnType<typeof useRealApp>;
let canvas: ReturnType<typeof fakeCanvas>;
beforeEach(async () => {
  stubBrowser();
  server = useRealApp();
  canvas = fakeCanvas();
  window.localStorage.clear();
  await send("PUT", "/api/profile", { fullName: "Avery Tester" });
  await send("POST", "/api/history", {
    experience: [
      { company: "Penn Medicine", title: "Registered Nurse", startDate: "2019-03-01", isCurrent: true },
      { company: "Camden Clinic", title: "Nursing Assistant", startDate: "2015-06-01", endDate: "2018-12-01" },
    ],
  });
});
afterEach(() => {
  cleanup();
  canvas.restore();
  server.close();
  window.location.hash = "";
});

async function showHome() {
  const me = (await (await fetch("/api/me")).json()) as { profile: Parameters<typeof Home>[0]["profile"] };
  const career = (await (await fetch("/api/history")).json()) as CareerFile;
  render(<Home profile={me.profile} career={career} careerError={null} onProfileSaved={() => {}} />);
  await screen.findByRole("region", { name: "Schedule" });
}

const stored = () => JSON.parse(window.localStorage.getItem("docier:workspace:home") ?? "null");
const saved = () => JSON.parse(window.localStorage.getItem("docier:workspace:home:saved") ?? "[]");

async function moveToBottom(user: ReturnType<typeof userEvent.setup>, panel: string) {
  await user.click(screen.getByRole("button", { name: `Move ${panel}` }));
  await user.click(await screen.findByRole("menuitem", { name: "Bottom strip" }));
}

async function openLayout(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /^Layout: / }));
}

async function saveAs(user: ReturnType<typeof userEvent.setup>, name: string) {
  await openLayout(user);
  await user.click(await screen.findByRole("menuitem", { name: "Save this layout as…" }));
  const dialog = await screen.findByRole("dialog", { name: "Save this layout" });
  const field = within(dialog).getByRole("textbox", { name: "Name" });
  await user.clear(field);
  if (name) await user.type(field, name);
  await user.click(within(dialog).getByRole("button", { name: "Save" }));
  return dialog;
}

describe("The bottom strip toggle", () => {
  it("is in the bar on Home, beside the Layout menu", async () => {
    await showHome();
    expect(screen.getByRole("button", { name: "Show the bottom strip" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("button", { name: "Layout: Default" })).toBeTruthy();
  });

  it("says where to start when nothing is on the strip, and changes nothing", async () => {
    await showHome();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Show the bottom strip" }));
    await waitFor(() => expect(document.querySelector(".home-ws-note")).not.toBeNull());
    const note = document.querySelector(".home-ws-note") as HTMLElement;
    expect(note.textContent).toContain("Nothing is on the bottom strip yet. Move a panel there from its grip.");
    expect(within(note).queryByRole("button", { name: "Undo" })).toBeNull();
    expect(stored()).toBeNull();
  });

  it("hides the strip and keeps its panel, and Ctrl+J shows it again, but not from a search box", async () => {
    await showHome();
    const user = userEvent.setup();
    await moveToBottom(user, "Activity");
    expect(await screen.findByRole("region", { name: "Activity" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Hide the bottom strip" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Activity" })).toBeNull());
    expect(stored().bottomHidden).toBe(true);
    expect(screen.getByRole("button", { name: "Show the bottom strip" }).getAttribute("aria-pressed")).toBe("false");

    await user.keyboard("{Control>}j{/Control}");
    const activity = await screen.findByRole("region", { name: "Activity" });
    expect(stored().bottomHidden).toBeUndefined();

    await user.click(within(activity).getByRole("button", { name: "Search activity" }));
    const box = await within(activity).findByRole("searchbox", { name: "Search activity" });
    box.focus();
    await user.keyboard("{Control>}j{/Control}");
    expect(screen.getByRole("region", { name: "Activity" })).toBeTruthy();
  });
});

describe("The Layout menu", () => {
  it("saves the layout on screen by name, names it in the bar, and brings it back, undoably", async () => {
    await showHome();
    const user = userEvent.setup();
    await moveToBottom(user, "Activity");
    await saveAs(user, "Planning");
    expect(await screen.findByRole("button", { name: "Layout: Planning" })).toBeTruthy();
    expect(saved().map((item: { name: string }) => item.name)).toEqual(["Planning"]);

    await moveToBottom(user, "Schedule");
    expect(await screen.findByRole("button", { name: "Layout: Custom" })).toBeTruthy();

    await openLayout(user);
    await user.click(await screen.findByRole("menuitemradio", { name: "Planning" }));
    expect(await screen.findByRole("button", { name: "Layout: Planning" })).toBeTruthy();
    expect(stored().bottom.tabs).toEqual(["activity"]);

    await user.keyboard("{Control>}z{/Control}");
    expect(await screen.findByRole("button", { name: "Layout: Custom" })).toBeTruthy();
  });

  it("explains a name it can't take, beside the field", async () => {
    await showHome();
    const user = userEvent.setup();
    await moveToBottom(user, "Activity");
    let dialog = await saveAs(user, "");
    expect(within(dialog).getByText("Give the layout a name.")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    dialog = await saveAs(user, "default");
    expect(within(dialog).getByText("Default is Home's own layout. Pick another name.")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await saveAs(user, "Planning");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Save this layout" })).toBeNull());
    await moveToBottom(user, "Schedule");
    dialog = await saveAs(user, "planning");
    expect(within(dialog).getByText("You already have a layout called Planning.")).toBeTruthy();
    expect(saved()).toHaveLength(1);
  });

  it("manages saved layouts: renames, replaces with the layout on screen, and removes after asking", async () => {
    await showHome();
    const user = userEvent.setup();
    await moveToBottom(user, "Activity");
    await saveAs(user, "Planning");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Save this layout" })).toBeNull());

    await openLayout(user);
    await user.click(await screen.findByRole("menuitem", { name: "Manage saved layouts…" }));
    const dialog = await screen.findByRole("dialog", { name: "Saved layouts" });
    const name = within(dialog).getByRole("textbox", { name: "Name of Planning" });
    await user.clear(name);
    await user.type(name, "Week");
    await user.click(within(dialog).getByRole("button", { name: "Rename Planning" }));
    await waitFor(() => expect(saved()[0].name).toBe("Week"));

    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    await moveToBottom(user, "Schedule");
    await openLayout(user);
    await user.click(await screen.findByRole("menuitem", { name: "Manage saved layouts…" }));
    const again = await screen.findByRole("dialog", { name: "Saved layouts" });
    await user.click(within(again).getByRole("button", { name: "Replace Week with this layout" }));
    await waitFor(() => expect(saved()[0].layout.bottom.tabs).toEqual(["activity", "schedule"]));
    expect(await screen.findByRole("button", { name: "Layout: Week" })).toBeTruthy();

    await user.click(within(again).getByRole("button", { name: "Remove Week" }));
    const confirm = await screen.findByRole("alertdialog", { name: "Remove Week?" });
    await user.click(within(confirm).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(saved()).toEqual([]));
  });

  it("adds a closed panel back, and resets Home only when it isn't the default", async () => {
    await showHome();
    const user = userEvent.setup();
    await openLayout(user);
    expect(screen.queryByRole("menuitem", { name: "Reset Home to its default" })).toBeNull();
    expect((await screen.findByRole("menuitem", { name: "Every panel is open" })).getAttribute("aria-disabled")).toBe("true");
    await user.keyboard("{Escape}");

    const activity = screen.getByRole("region", { name: "Activity" });
    await user.click(within(activity).getByRole("button", { name: "Close Activity" }));
    await openLayout(user);
    await user.click(await screen.findByRole("menuitem", { name: "Add Activity" }));
    expect(await screen.findByRole("region", { name: "Activity" })).toBeTruthy();

    await moveToBottom(user, "Activity");
    await openLayout(user);
    await user.click(await screen.findByRole("menuitem", { name: "Reset Home to its default" }));
    await waitFor(() => expect(stored()).toBeNull());
    expect(screen.getByRole("button", { name: "Layout: Default" })).toBeTruthy();
  });
});

describe("Naming a layout", () => {
  it("starts in the Name field, and Enter saves", async () => {
    await showHome();
    const user = userEvent.setup();
    await moveToBottom(user, "Activity");
    await openLayout(user);
    await user.click(await screen.findByRole("menuitem", { name: "Save this layout as…" }));
    const dialog = await screen.findByRole("dialog", { name: "Save this layout" });
    const field = within(dialog).getByRole("textbox", { name: "Name" });
    await waitFor(() => expect(document.activeElement).toBe(field));
    await user.keyboard("Planning{Enter}");
    await waitFor(() => expect(saved().map((item: { name: string }) => item.name)).toEqual(["Planning"]));
  });
});

describe("Review fixes for the Layout menu", () => {
  it("stays out of the bar while Home has no panels on screen", async () => {
    server.close();
    server = useRealApp();
    await send("PUT", "/api/profile", { fullName: "Avery Tester" });
    const me = (await (await fetch("/api/me")).json()) as { profile: Parameters<typeof Home>[0]["profile"] };
    const career = (await (await fetch("/api/history")).json()) as CareerFile;
    render(<Home profile={me.profile} career={career} careerError={null} onProfileSaved={() => {}} />);
    await screen.findByRole("heading", { name: "Start your story" });
    expect(screen.queryByRole("button", { name: /^Layout: / })).toBeNull();
    expect(screen.queryByRole("button", { name: "Show the bottom strip" })).toBeNull();
  });

  it("leaves Ctrl+J and Ctrl+Z alone while a dialog is open", async () => {
    await showHome();
    const user = userEvent.setup();
    await moveToBottom(user, "Activity");
    await openLayout(user);
    await user.click(await screen.findByRole("menuitem", { name: "Save this layout as…" }));
    const dialog = await screen.findByRole("dialog", { name: "Save this layout" });
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole("textbox", { name: "Name" })));
    within(dialog).getByRole("button", { name: "Cancel" }).focus();
    expect(document.activeElement?.textContent).toBe("Cancel");
    // Whether or not the dialog lets a key reach the page, Home's keys wait while it is open.
    fireEvent.keyDown(document.body, { key: "j", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    expect(stored().bottom.tabs).toEqual(["activity"]);
    expect(stored().bottomHidden).toBeUndefined();
  });
});

describe("The Layout button", () => {
  it("is an icon that names the layout to a screen reader and on hover, not in words on the bar", async () => {
    await showHome();
    const button = screen.getByRole("button", { name: "Layout: Default" });
    expect(button.textContent).toBe("");
    expect(button.querySelector("svg")).not.toBeNull();
    expect(button.getAttribute("title")).toBe("Layout: Default");
  });
});

describe("Where the layout controls sit", () => {
  it("puts the Layout icon and the strip toggle at the bar's right end, just before the assistant panel button", async () => {
    await showHome();
    const end = document.querySelector(".home-bar-end") as HTMLElement;
    const buttons = within(end).getAllByRole("button").map((button) => button.getAttribute("aria-label"));
    const panel = buttons.findIndex((label) => /assistant panel$/.test(label ?? ""));
    expect(panel).toBeGreaterThan(1);
    expect(buttons.slice(panel - 2, panel)).toEqual(["Layout: Default", "Show the bottom strip"]);
  });
});

describe("Review fixes for the Layout menu, second round", () => {
  it("keeps a panel on a hidden strip on the page, so it comes back as it was", async () => {
    await showHome();
    const user = userEvent.setup();
    await moveToBottom(user, "Activity");
    const activity = await screen.findByRole("region", { name: "Activity" });
    await user.click(screen.getByRole("button", { name: "Hide the bottom strip" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Activity" })).toBeNull());
    await user.click(screen.getByRole("button", { name: "Show the bottom strip" }));
    expect(await screen.findByRole("region", { name: "Activity" })).toBe(activity);
  });

  it("leaves Ctrl+J alone while a pop-up that isn't modal is open", async () => {
    await showHome();
    const user = userEvent.setup();
    await moveToBottom(user, "Activity");
    const popup = document.createElement("div");
    popup.setAttribute("role", "dialog");
    popup.innerHTML = "<button type='button'>Next year</button>";
    document.body.append(popup);
    try {
      popup.querySelector("button")!.focus();
      fireEvent.keyDown(document.activeElement!, { key: "j", ctrlKey: true });
      expect(stored().bottomHidden).toBeUndefined();
    } finally {
      popup.remove();
    }
  });

  it("moves through the layout rows with the arrow keys", async () => {
    await showHome();
    const user = userEvent.setup();
    await moveToBottom(user, "Activity");
    await saveAs(user, "Planning");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Save this layout" })).toBeNull());
    await openLayout(user);
    (await screen.findByRole("menuitemradio", { name: "Default" })).focus();
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(screen.getByRole("menuitemradio", { name: "Planning" }));
  });

  it("says a save only lasts while Home is open when this browser couldn't keep it", async () => {
    await showHome();
    const user = userEvent.setup();
    await moveToBottom(user, "Activity");
    const setItem = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === "docier:workspace:home:saved") throw new DOMException("full", "QuotaExceededError");
      setItem.call(this, key, value);
    });
    try {
      await saveAs(user, "Planning");
      expect(await screen.findByText(/Planning.*only while Home is open/)).toBeTruthy();
    } finally {
      spy.mockRestore();
    }
  });
});
