import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HomeCenter } from "./HomeCenter";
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
});
afterEach(() => {
  cleanup();
  canvas.restore();
  server.close();
});

const center = () => <HomeCenter revision={0} focusRoleId={null} onSelectRole={() => {}} viewRequest={null} onStart={vi.fn()} />;

describe("Home with no jobs or schools", () => {
  it("keeps Schedule under the start card while something is on it, such as a task outliving its job", async () => {
    await send("POST", "/api/plans", { title: "Job search plan", horizon: "90 days", tasks: [{ title: "Send references", dueOn: "2099-01-05" }] });
    render(center());
    expect(await screen.findByRole("heading", { name: "Start your story" })).toBeTruthy();
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    expect(await within(schedule).findByText("Send references")).toBeTruthy();
  });

  it("shows only the start card when nothing is on the schedule", async () => {
    render(center());
    expect(await screen.findByRole("heading", { name: "Start your story" })).toBeTruthy();
    await new Promise((done) => setTimeout(done, 300));
    expect(screen.queryByRole("region", { name: "Schedule" })).toBeNull();
  });
});
