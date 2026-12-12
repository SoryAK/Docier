import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RestoreBackup } from "./RestoreBackup";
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

const jobs = () => server.db.prepare("SELECT company FROM work_history ORDER BY company").all().map((row) => row.company);

function open() {
  const onClose = vi.fn();
  const onRestored = vi.fn();
  render(<RestoreBackup onClose={onClose} onRestored={onRestored} />);
  return { user: userEvent.setup({ applyAccept: false }), onClose, onRestored };
}

const choose = (user: ReturnType<typeof userEvent.setup>, file: File) =>
  user.upload(document.querySelector<HTMLInputElement>("input[type=file]")!, file);
const restoreButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Restore", hidden: true });

describe("Restore backup", () => {
  it("puts a deleted job back, keeps a newer one, and reloads only when asked", async () => {
    await server.addRole("Giants Direct");
    const backup = await (await fetch("/api/portability/export")).arrayBuffer();
    server.db.exec("DELETE FROM work_history");
    await server.addRole("Newer job");

    const { user, onRestored } = open();
    await choose(user, new File([backup], "docier-backup.zip", { type: "application/zip" }));
    expect(server.requests.some((request) => request.path.endsWith("/restore"))).toBe(false);
    await user.click(restoreButton());

    const reload = await screen.findByRole("button", { name: "Reload Docier", hidden: true });
    expect(jobs()).toEqual(["Giants Direct", "Newer job"]);
    expect(onRestored).not.toHaveBeenCalled();
    await user.click(reload);
    expect(onRestored).toHaveBeenCalledOnce();
  });

  it("says when the file isn't a backup, and changes nothing", async () => {
    await server.addRole("Giants Direct");
    const { user } = open();
    await choose(user, new File(["not a zip"], "holiday.zip"));
    await user.click(restoreButton());
    expect(await screen.findByText(/isn't a Docier backup/)).toBeTruthy();
    expect(jobs()).toEqual(["Giants Direct"]);
  });

  it("lets you try again when Docier can't be reached", async () => {
    const { user } = open();
    await choose(user, new File(["anything"], "docier-backup.zip"));
    server.failWhen((method) => method === "POST");
    await user.click(restoreButton());
    expect(await screen.findByText(/didn't finish/)).toBeTruthy();
    await waitFor(() => expect(restoreButton().disabled).toBe(false));
  });

  it("reloads on leaving when a restore may have half happened, but not after a refusal", async () => {
    const refused = open();
    await choose(refused.user, new File(["not a zip"], "holiday.zip"));
    await refused.user.click(restoreButton());
    await screen.findByText(/isn't a Docier backup/);
    await refused.user.click(screen.getByRole("button", { name: "Cancel", hidden: true }));
    expect([refused.onClose.mock.calls.length, refused.onRestored.mock.calls.length]).toEqual([1, 0]);
    cleanup();

    const unsure = open();
    await choose(unsure.user, new File(["anything"], "docier-backup.zip"));
    server.failWhen((method) => method === "POST");
    await unsure.user.click(restoreButton());
    await unsure.user.click(await screen.findByRole("button", { name: "Close and reload", hidden: true }));
    expect([unsure.onClose.mock.calls.length, unsure.onRestored.mock.calls.length]).toEqual([0, 1]);
  });
});
