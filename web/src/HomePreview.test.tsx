import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CareerFile } from "@core/career-file";
import { Home } from "./Home";
import { pageSettings, send } from "./test/career-page";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { fakeCanvas } from "./test/canvas";

let server: ReturnType<typeof useRealApp>;
let canvas: ReturnType<typeof fakeCanvas>;
beforeEach(async () => {
  stubBrowser();
  server = useRealApp();
  canvas = fakeCanvas();
  await send("PUT", "/api/profile", { fullName: "Jordan Avery", headline: "Field Service Engineer", githubUrl: "https://example.com/jordan" });
  await send("POST", "/api/history", {
    experience: [{ company: "Keystone Foods", title: "Maintenance Technician", startDate: "2017-06-01", isCurrent: true }],
  });
  await pageSettings(["profile", "history"]);
});
afterEach(() => {
  cleanup();
  canvas.restore();
  server.close();
  window.location.hash = "";
});

async function showHome() {
  const me = (await (await fetch("/api/me")).json()) as { profile: Parameters<typeof Home>[0]["profile"] };
  const career = (await (await fetch("/api/history")).json()) as CareerFile;
  render(<Home profile={me.profile} career={career} careerError={null} onProfileSaved={() => {}} />);
}

describe("previewing the career page from Home", () => {
  it("shows the page as it would publish, and only the links that are set", async () => {
    window.location.hash = "#/history?preview=bio";
    await showHome();
    expect(await screen.findByRole("button", { name: "Your preview" })).toBeTruthy();
    expect(await screen.findByRole("main", { name: "Career page preview" })).toBeTruthy();
    const profile = screen.getByRole("region", { name: "Profile" });
    expect(within(profile).getByText("Jordan Avery")).toBeTruthy();
    expect(within(profile).getByRole("link", { name: "GitHub" })).toBeTruthy();
    expect(within(profile).queryByLabelText(/LinkedIn/)).toBeNull();
    expect(within(profile).queryByLabelText(/Site/)).toBeNull();
  });

  it("goes back to your own Career History when the preview ends", async () => {
    window.location.hash = "#/history?preview=bio";
    const user = userEvent.setup();
    await showHome();
    await screen.findByRole("main", { name: "Career page preview" });
    await user.click(screen.getByRole("button", { name: "Exit preview" }));
    expect(screen.queryByRole("main", { name: "Career page preview" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Your preview" })).toBeNull();
  });
});
