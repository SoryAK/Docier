import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkMapRole } from "@core/work-map";
import { RoleDraftDialog } from "./CareerHistoryCard";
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

const roles = async () => ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;

describe("Career History's add form", () => {
  it("adds a role with the group you give it", async () => {
    const user = userEvent.setup();
    const saved = vi.fn();
    render(<RoleDraftDialog kind="job" onClose={() => {}} onSaved={saved} />);
    await user.type(await screen.findByLabelText("Title"), "Caregiver");
    await user.type(screen.getByRole("combobox", { name: "Group" }), "Care");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(saved).toHaveBeenCalled());
    expect((await roles()).find((role) => role.title === "Caregiver")?.careerGroup).toBe("Care");
  });
});
