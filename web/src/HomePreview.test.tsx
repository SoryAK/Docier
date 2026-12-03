import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CareerFile } from "@core/career-file";
import { Home } from "./Home";
import { announceRelayChange } from "./relay-status";
import { PNG, pageSettings, send } from "./test/career-page";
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

  it("ends when you go to another page, so Career History opens as your own list again", async () => {
    window.location.hash = "#/history?preview=bio";
    const user = userEvent.setup();
    await showHome();
    await screen.findByRole("main", { name: "Career page preview" });
    // A link or the back button, since the menu is hidden while previewing.
    window.location.hash = "#/documents";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Exit preview" })).toBeNull());
    await user.click(screen.getByRole("button", { name: "Career History" }));
    expect(screen.queryByRole("main", { name: "Career page preview" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Your preview" })).toBeNull();
  });

  it("never shows the owner's private bio or street address from the profile card", async () => {
    await send("PUT", "/api/profile", { fullName: "Jordan Avery", bio: "Private bio for me only", address: "123 Main St", city: "York", state: "PA" });
    await send("PUT", "/api/work-map/settings", { slug: "jordan", visibility: "anonymous", sections: ["profile", "history"] });
    window.location.hash = "#/history?preview=bio";
    const user = userEvent.setup();
    await showHome();
    await screen.findByRole("main", { name: "Career page preview" });
    await waitFor(() => expect(screen.getByRole("region", { name: "Profile" }).querySelector("h2")?.textContent).toBeTruthy());
    // An anonymous page carries no bio, so there's nothing for Get to know me to open.
    expect(screen.queryByRole("button", { name: "Get to know me" })).toBeNull();
    expect(within(screen.getByRole("region", { name: "Profile" })).queryByText("Private bio for me only")).toBeNull();
    // It carries the state, never the street.
    await user.click(await screen.findByRole("button", { name: "Request location" }));
    const place = screen.getByRole("dialog", { name: "Location" });
    expect(within(place).queryByText(/123 Main St/)).toBeNull();
    expect(within(place).getByText("PA")).toBeTruthy();
  });

  it("follows a change to the page's settings while previewing", async () => {
    window.location.hash = "#/history?preview=bio";
    await showHome();
    const profile = await screen.findByRole("region", { name: "Profile" });
    await within(profile).findByText("Jordan Avery");
    await send("PUT", "/api/profile", { fullName: "Jordan Lee" });
    announceRelayChange();
    expect(await within(profile).findByText("Jordan Lee")).toBeTruthy();
  });

  it("leaves the preview to show a search result", async () => {
    window.location.hash = "#/history?preview=bio";
    const user = userEvent.setup();
    await showHome();
    await screen.findByRole("main", { name: "Career page preview" });
    await user.click(screen.getAllByRole("button", { name: /Search/ })[0]!);
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("combobox"), "Keystone");
    await user.click(await within(dialog).findByRole("option", { name: /Keystone Foods/ }));
    expect(screen.queryByRole("main", { name: "Career page preview" })).toBeNull();
  });

  it("shows the profile photo as the page will publish it", async () => {
    const avatar = new FormData();
    avatar.append("avatar", new File([PNG], "me.png", { type: "image/png" }));
    await fetch("/api/profile/avatar", { method: "POST", body: avatar });
    window.location.hash = "#/history?preview=bio";
    await showHome();
    const profile = await screen.findByRole("region", { name: "Profile" });
    await within(profile).findByText("Jordan Avery");
    await waitFor(() => expect(profile.querySelector("img")?.getAttribute("src")).toMatch(/^data:image\/jpeg;base64,/));
  });
});
