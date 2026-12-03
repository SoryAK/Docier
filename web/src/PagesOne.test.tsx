import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DocumentsPage } from "./DocumentsPage";
import { NetworkPage } from "./NetworkPage";
import { ToolsPage } from "./ToolsPage";
import { send } from "./test/career-page";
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

describe("My Docs with one file", () => {
  it("lists it once, with no sort", async () => {
    const form = new FormData();
    form.append("file", new File(["Avery Tester, Registered Nurse"], "avery-resume.txt", { type: "text/plain" }));
    form.append("category", "resume");
    await fetch("/api/documents", { method: "POST", body: form });
    render(<DocumentsPage />);
    expect(await screen.findByRole("heading", { name: "All files" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Recently added" })).toBeNull();
    expect(screen.queryByLabelText("Sort")).toBeNull();
  });
});

describe("My Tools with one tool", () => {
  it("offers the ways in, with no search, chips, picking, kits, export or zero total", async () => {
    await send("POST", "/api/tools", { name: "Stethoscope" });
    render(<ToolsPage />);
    expect(await screen.findByText("1 tool")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Add a tool/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Share/ })).toBeTruthy();
    for (const name of ["Select", "+ New kit", "Export CSV"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByRole("searchbox", { name: "Search tools" })).toBeNull();
    expect(document.querySelector(".tools-totals")?.textContent).toBe("1 tool");
  });
});

describe("adding a person", () => {
  it("finishes with the same words it started with", async () => {
    const user = userEvent.setup();
    render(<NetworkPage />);
    await screen.findByText("No one yet");
    await user.click(screen.getByRole("button", { name: "Add person" }));
    const dialog = await screen.findByRole("dialog", { name: "Add person" });
    expect(within(dialog).getByRole("button", { name: "Add person" })).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Save" })).toBeNull();
  });
});
