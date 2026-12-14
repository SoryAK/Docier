import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExportBackup } from "./ExportBackup";
import { RestoreBackup } from "./RestoreBackup";
import { stubBrowser, useRealApp } from "./test/app-fetch";

let server: ReturnType<typeof useRealApp>;
let downloads: Blob[];
let names: string[];
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
  downloads = [];
  names = [];
  URL.createObjectURL ??= () => "";
  URL.revokeObjectURL ??= () => {};
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    downloads.push(blob as Blob);
    return "blob:backup";
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
});
afterEach(() => {
  cleanup();
  server.close();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

const PASSWORD = "harbor lantern 42";
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name, { selector: "input" });
const exportButton = () => screen.getByRole("button", { name: "Export", hidden: true });

describe("Back up Docier", () => {
  it("protects the backup with a password by default, and it restores only with that password", async () => {
    await server.addRole("Giants Direct");
    const onClose = vi.fn();
    render(<ExportBackup onClose={onClose} />);
    const user = userEvent.setup({ applyAccept: false });

    expect(screen.getByRole("switch", { name: "Protect with a password", hidden: true })).toHaveProperty("checked", true);
    expect(screen.getByText(/Docier can't recover this password/)).toBeTruthy();

    // Checked before anything is made.
    await user.type(field("Password"), "short");
    await user.type(field("Type it again"), "short");
    await user.click(exportButton());
    expect(await screen.findByText("Use at least 8 characters.")).toBeTruthy();
    await user.clear(field("Password"));
    await user.clear(field("Type it again"));
    await user.type(field("Password"), PASSWORD);
    await user.type(field("Type it again"), "harbor lantern 43");
    await user.click(exportButton());
    expect(await screen.findByText("The two passwords don't match.")).toBeTruthy();
    expect(server.requests.some((request) => request.path.endsWith("/portability/export"))).toBe(false);

    await user.clear(field("Type it again"));
    await user.type(field("Type it again"), PASSWORD);
    await user.click(exportButton());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(downloads).toHaveLength(1);
    const backup = await downloads[0]!.arrayBuffer();
    expect(new TextDecoder().decode(backup.slice(0, 8))).toBe("DOCLOCK1");
    expect(names).toEqual(["docier-backup.docier"]);
    expect(window.localStorage.getItem("docier:last-backup")).not.toBeNull();
    cleanup();

    // Restoring the protected file elsewhere asks for its password.
    server.db.exec("DELETE FROM work_history");
    const onRestored = vi.fn();
    render(<RestoreBackup onClose={() => {}} onRestored={onRestored} />);
    const picker = document.querySelector<HTMLInputElement>('input[type=file][accept*="zip"]')!;
    expect(picker.accept.split(",")).toContain(".docier");
    await user.upload(picker, new File([backup], "docier-backup.docier"));
    const restore = () => screen.getByRole("button", { name: "Restore", hidden: true });
    await user.click(restore());
    expect(await screen.findByText("This backup is protected. Type its password, then restore.")).toBeTruthy();
    await user.type(field("Backup password"), "not the password");
    await user.click(restore());
    expect(await screen.findByText("That password doesn't open this backup. Nothing was changed.")).toBeTruthy();
    expect(server.db.prepare("SELECT COUNT(*) AS n FROM work_history").get()).toEqual({ n: 0 });
    await user.clear(field("Backup password"));
    await user.type(field("Backup password"), PASSWORD);
    await user.click(restore());
    expect(await screen.findByText(/Your backup is back/)).toBeTruthy();
    expect(server.db.prepare("SELECT company FROM work_history").all()).toEqual([{ company: "Giants Direct" }]);
    // Typing every field and two deliberately slow password checks take a few seconds.
  }, 20_000);

  it("makes a plain backup when protection is turned off, and says who can read it", async () => {
    render(<ExportBackup onClose={() => {}} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("switch", { name: "Protect with a password", hidden: true }));
    expect(screen.queryByLabelText("Password", { selector: "input" })).toBeNull();
    expect(screen.getByText(/Anyone who gets this file can read everything in it/)).toBeTruthy();
    await user.click(exportButton());
    await waitFor(() => expect(downloads).toHaveLength(1));
    const backup = await downloads[0]!.arrayBuffer();
    expect(new TextDecoder().decode(backup.slice(0, 2))).toBe("PK");
    expect(names).toEqual(["docier-backup.zip"]);
  });
});
