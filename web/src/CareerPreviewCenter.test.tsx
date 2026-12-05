import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CareerPreviewProvider } from "./CareerPreviewData";
import { CareerPreviewCenter } from "./CareerPreviewCenter";
import { CareerPreviewList } from "./CareerPreviewList";
import { PNG, pageSettings, send } from "./test/career-page";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { fakeCanvas } from "./test/canvas";

let server: ReturnType<typeof useRealApp>;
let canvas: ReturnType<typeof fakeCanvas>;
let roleId = "";
beforeEach(async () => {
  stubBrowser();
  server = useRealApp();
  canvas = fakeCanvas();
  await send("PUT", "/api/profile", { fullName: "Jordan Avery" });
  await send("POST", "/api/history", {
    experience: [
      {
        company: "Keystone Foods",
        title: "Maintenance Technician",
        startDate: "2017-06-01",
        isCurrent: true,
        description: "Kept three filling lines running.",
        achievements: ["Trained twelve new technicians."],
      },
    ],
  });
  roleId = ((await (await send("GET", "/api/work-map")).json()) as { roles: Array<{ id: string }> }).roles[0]!.id;
  // A photo that stays private.
  const form = new FormData();
  form.append("photo", new File([PNG], "private-panel.png", { type: "image/png" }));
  await fetch(`/api/work-map/roles/${roleId}/photos`, { method: "POST", body: form });
  await pageSettings(["profile", "history", "media", "map"]);
});
afterEach(() => {
  cleanup();
  canvas.restore();
  server.close();
});

const show = () =>
  render(
    <CareerPreviewProvider active revision={0}>
      <CareerPreviewList />
      <CareerPreviewCenter />
    </CareerPreviewProvider>,
  );

describe("the preview's main view", () => {
  it("counts jobs, tenure and cities, and shows the timeline and highlights", async () => {
    show();
    const main = await screen.findByRole("main", { name: "Career page preview" });
    for (const label of ["Jobs", "Tenure", "Cities"]) expect(within(main).getByText(label)).toBeTruthy();
    expect(within(main).getByRole("region", { name: "Career timeline" })).toBeTruthy();
    expect(within(main).getByRole("region", { name: "Highlights" })).toBeTruthy();
  });

  it("opens a job to read, with nothing to change and nothing private", async () => {
    const user = userEvent.setup();
    show();
    await user.click((await screen.findAllByRole("button", { name: /Keystone Foods/ }))[0]!);
    const job = await screen.findByRole("region", { name: "Maintenance Technician preview" });
    expect(within(job).getByText("Kept three filling lines running.")).toBeTruthy();
    expect(within(job).getByText("Trained twelve new technicians.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    // The photo was never shown on the page, so the preview has none.
    expect(job.querySelectorAll("img")).toHaveLength(0);
    await user.click(within(job).getByRole("button", { name: "Back" }));
    expect(screen.queryByRole("region", { name: "Maintenance Technician preview" })).toBeNull();
  });
});

describe("the preview with one job", () => {
  it("leaves out miles until there are two places to travel between", async () => {
    show();
    const main = await screen.findByRole("main", { name: "Career page preview" });
    expect(within(main).getByText("Jobs")).toBeTruthy();
    expect(within(main).queryByText("Miles traveled")).toBeNull();
  });

  it("shows a visitor nothing in Highlights for a job with nothing written", async () => {
    await send("POST", "/api/history", {
      experience: [{ company: "Penn Medicine", title: "Registered Nurse", startDate: "2019-03-01", isCurrent: true }],
    });
    show();
    const highlights = await screen.findByRole("region", { name: "Highlights" });
    expect(await within(highlights).findByText("Penn Medicine")).toBeTruthy();
    expect(within(highlights).queryByText(/Nothing written/)).toBeNull();
  });
});
