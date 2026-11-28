import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DocumentsPage } from "./DocumentsPage";
import { NetworkPage } from "./NetworkPage";
import { ToolsPage } from "./ToolsPage";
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

describe("My Docs with no files", () => {
  it("offers Upload once, with the message, and says the size limit", async () => {
    render(<DocumentsPage />);
    const empty = (await screen.findByText("No files yet")).closest(".documents-empty") as HTMLElement;
    expect(within(empty).getByRole("button", { name: "Upload" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Upload" })).toHaveLength(1);
    expect(within(empty).getByText(/up to 25 MB/)).toBeTruthy();
    expect(screen.queryByText(/an offer/)).toBeNull();
  });
});

describe("My Tools with no tools", () => {
  it("says a tool can go on the career page, and offers both ways in with the message", async () => {
    render(<ToolsPage />);
    expect(await screen.findByText(/Private unless you put one on your career page\./)).toBeTruthy();
    const start = (await screen.findByText("Add your first tool, or add several from photos.")).closest(".tools-start") as HTMLElement;
    expect(within(start).getByRole("button", { name: /Add a tool/ })).toBeTruthy();
    expect(within(start).getByRole("button", { name: /Add from photos/ })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Add a tool/ })).toHaveLength(1);
  });
});

describe("My Network with no one in it", () => {
  it("shows one message across the page, with Add person in it", async () => {
    render(<NetworkPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "My Network" })).toBeTruthy();
    const empty = (await screen.findByText("No one yet")).closest(".network-empty") as HTMLElement;
    expect(within(empty).getByRole("button", { name: "Add person" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Add person" })).toHaveLength(1);
    expect(screen.queryByText("Choose a person")).toBeNull();
  });
});
