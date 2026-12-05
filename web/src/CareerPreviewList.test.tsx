import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CareerPreviewProvider } from "./CareerPreviewData";
import { CareerPreviewList } from "./CareerPreviewList";
import { pageSettings, send, toolWithPhoto } from "./test/career-page";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { fakeCanvas } from "./test/canvas";

let server: ReturnType<typeof useRealApp>;
let canvas: ReturnType<typeof fakeCanvas>;
beforeEach(async () => {
  stubBrowser();
  server = useRealApp();
  canvas = fakeCanvas();
  await send("PUT", "/api/profile", { fullName: "Jordan Avery" });
  await send("POST", "/api/history", { experience: [{ company: "Keystone Foods", title: "Maintenance Technician" }], skills: ["PLC programming"] });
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
    </CareerPreviewProvider>,
  );

describe("the preview's Career History", () => {
  it("lists the published jobs, says nothing is published yet, and shows skills when that section is on", async () => {
    await pageSettings(["profile", "history", "skills"]);
    show();
    expect(await screen.findByRole("button", { name: /Keystone Foods/ })).toBeTruthy();
    expect(screen.getByText(/Local preview\. Nothing has been published\./)).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Skills" })).getByText("PLC programming")).toBeTruthy();
  });

  it("leaves out a section that's turned off", async () => {
    await pageSettings(["profile", "history"]);
    show();
    await screen.findByRole("button", { name: /Keystone Foods/ });
    expect(screen.queryByRole("region", { name: "Skills" })).toBeNull();
    expect(screen.queryByText("PLC programming")).toBeNull();
  });

  it("shows the tools chosen for the page", async () => {
    await toolWithPhoto("Drill");
    await pageSettings(["profile", "history", "tools"]);
    show();
    const tools = await screen.findByRole("region", { name: "Tools" });
    expect(within(tools).getByText("Drill")).toBeTruthy();
  });

  it("drops the owner's note in the recruiter's view", async () => {
    await pageSettings(["profile", "history"]);
    const user = userEvent.setup();
    show();
    await screen.findByRole("button", { name: /Keystone Foods/ });
    await user.click(screen.getByRole("button", { name: "Recruiter" }));
    expect(screen.getByRole("button", { name: "Recruiter" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText(/Local preview/)).toBeNull();
  });

  it("says when the preview can't be built", async () => {
    server.failWhen((method, path) => method === "GET" && path === "/api/work-map/preview");
    show();
    expect(await screen.findByText("Could not build the preview.")).toBeTruthy();
  });
});
