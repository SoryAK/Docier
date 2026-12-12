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

describe("stories in the preview", () => {
  it("shows a story inside its job, marked when it isn't checked yet", async () => {
    const user = userEvent.setup();
    const role = ((await (await send("GET", "/api/work-map")).json()) as { roles: Array<{ id: string; achievementIds: string[] }> }).roles[0]!;
    const saved = await send("PUT", `/api/work-map/roles/${role.id}/achievements/${role.achievementIds[0]}/story`, {
      problem: "New technicians took months to be useful.",
      action: "I wrote a two-week bench course.",
      result: "Twelve technicians were running alone by week three.",
      numbers: [{ value: "12", label: "technicians" }],
      photos: [],
      alsoOn: [],
      featured: true,
    });
    expect(saved.status).toBe(200);
    await pageSettings(["profile", "history", "media", "map", "stories"]);
    show();
    // The featured story leads the page and points at its place in the job.
    const lead = await screen.findByRole("region", { name: "Featured story" });
    expect(within(lead).getByText(/New technicians took months/)).toBeTruthy();
    await user.click(within(lead).getByRole("button", { name: /Trained twelve new technicians/ }));
    const job = await screen.findByRole("region", { name: "Maintenance Technician preview" });
    expect(within(job).getByText("Not checked yet")).toBeTruthy();
    // Arriving from the featured story opens it; the summary closes and opens it again.
    const details = job.querySelector("details")!;
    expect(details.open).toBe(true);
    await user.click(within(job).getByText("Read the story"));
    expect(details.open).toBe(false);
    await user.click(within(job).getByText("Read the story"));
    expect(details.open).toBe(true);
    expect(within(job).getByText("I wrote a two-week bench course.")).toBeTruthy();
    expect(within(job).getByText("Twelve technicians were running alone by week three.")).toBeTruthy();
    expect(within(job).getByText("technicians")).toBeTruthy();
    expect(job.querySelector("details[id^='story-']")).toBeTruthy();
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
