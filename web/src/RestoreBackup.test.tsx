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
  it("puts a deleted job back, keeps a newer one, and says so in the same card before reloading on its own", async () => {
    await server.addRole("Giants Direct");
    const backup = await (await fetch("/api/portability/export")).arrayBuffer();
    server.db.exec("DELETE FROM work_history");
    await server.addRole("Newer job");

    const { user, onRestored } = open();
    await choose(user, new File([backup], "docier-backup.zip", { type: "application/zip" }));
    expect(server.requests.some((request) => request.path.endsWith("/restore"))).toBe(false);
    await user.click(restoreButton());

    // The same card says the backup is back, with nothing to click, long enough to read.
    expect(await screen.findByText("Your backup is back, with your career, profile and files.")).toBeTruthy();
    expect(jobs()).toEqual(["Giants Direct", "Newer job"]);
    expect(screen.queryByRole("button", { name: /Reload Docier|Go to Home|Cancel|Restore|Close/, hidden: true })).toBeNull();
    expect(onRestored).not.toHaveBeenCalled();
    // Then it goes away on its own and Docier reloads.
    await waitFor(() => expect(onRestored).toHaveBeenCalledOnce(), { timeout: 6000 });
  }, 15_000);

  it("can't be left while it says the backup is back", async () => {
    await server.addRole("Giants Direct");
    const backup = await (await fetch("/api/portability/export")).arrayBuffer();
    const { user, onClose, onRestored } = open();
    await choose(user, new File([backup], "docier-backup.zip", { type: "application/zip" }));
    await user.click(restoreButton());
    await screen.findByText("Your backup is back, with your career, profile and files.");
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    expect(onRestored).not.toHaveBeenCalled();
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

describe("restoring a protected backup", () => {
  const password = () => screen.queryByLabelText("Backup password", { selector: "input" });
  /** A file whose first bytes arrive only when `release` is called, or never readable at all. */
  function slowFile(bytes: Uint8Array, name: string, read: "slow" | "fails") {
    const file = new File([bytes as Uint8Array<ArrayBuffer>], name);
    let release = () => {};
    const head = bytes.slice(0, 8).buffer;
    file.slice = () =>
      ({
        arrayBuffer: () =>
          read === "fails"
            ? Promise.reject(new Error("unreadable"))
            : new Promise<ArrayBuffer>((resolve) => {
                release = () => resolve(head);
              }),
      }) as unknown as Blob;
    return { file, release: () => release() };
  }

  it("asks for the password of the file chosen last, even when an earlier file is read after it", async () => {
    const { user } = open();
    const plain = slowFile(new TextEncoder().encode("PK plain zip"), "old.zip", "slow");
    await choose(user, plain.file);
    await choose(user, new File([new TextEncoder().encode("DOCLOCK1 locked")], "new.docier"));
    expect(await screen.findByLabelText("Backup password", { selector: "input" })).toBeTruthy();
    // The first file's read finishes late; it no longer decides anything.
    plain.release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(password()).toBeTruthy();
  });

  it("offers the password field when the server says the backup needs one", async () => {
    await server.addRole("Giants Direct");
    const locked = await (
      await fetch("/api/portability/export", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "harbor lantern 42" }),
      })
    ).arrayBuffer();
    const { user } = open();
    await choose(user, slowFile(new Uint8Array(locked), "docier-backup.docier", "fails").file);
    expect(password()).toBeNull();
    await user.click(restoreButton());
    expect(await screen.findByText("This backup is protected. Type its password, then restore.")).toBeTruthy();
    expect(password()).toBeTruthy();
  });
});
