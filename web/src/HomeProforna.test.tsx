import { cleanup, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkMapRole } from "@core/work-map";
import { HomeProforna, StoryOffers, useFloatingBox } from "./HomeProforna";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { send } from "./test/career-page";

const realSize = { width: window.innerWidth, height: window.innerHeight };
const setWindow = (width: number, height: number) => {
  Object.defineProperty(window, "innerWidth", { value: width, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: height, configurable: true });
};
afterEach(() => setWindow(realSize.width, realSize.height));

describe("the popped-out chat", () => {
  it("opens inside the window even if the window shrank while it was docked", () => {
    setWindow(1600, 900);
    const { result, rerender } = renderHook(({ active }) => useFloatingBox(active, null, null, () => {}, () => {}), {
      initialProps: { active: false },
    });
    // Resized while docked (no resize listener runs then), then popped out.
    setWindow(1000, 600);
    rerender({ active: true });
    const { left, top, width, height } = result.current.style;
    expect(left + width).toBeLessThanOrEqual(1000);
    expect(top + height).toBeLessThanOrEqual(600);
  });
});

describe("a story request in chat", () => {
  const roles = [
    {
      id: "r1",
      title: "Support lead",
      organization: "Acme",
      achievements: ["Fixed the cracking hinge on the lid"],
      achievementIds: ["a1"],
      achievementTitles: ["Fixed the cracking hinge"],
    },
  ] as unknown as WorkMapRole[];

  it("offers to open the story editor for a match", async () => {
    const onOpen = vi.fn();
    render(<StoryOffers text="help me turn the hinge fix into a story" roles={roles} onOpen={onOpen} />);
    await userEvent.click(screen.getByRole("button", { name: "Open story editor: Fixed the cracking hinge \u00b7 Support lead at Acme" }));
    expect(onOpen).toHaveBeenCalledWith({
      roleId: "r1",
      achievementId: "a1",
      label: "Fixed the cracking hinge \u00b7 Support lead at Acme",
    });
  });

  it("shows nothing when nothing matches", () => {
    const { container } = render(<StoryOffers text="a story about the weather" roles={roles} onOpen={() => {}} />);
    expect(container.firstChild).toBeNull();
  });
});

describe("Chat offering a story editor", () => {
  let server: ReturnType<typeof useRealApp>;
  let sent: string[] = [];
  const realFetch = globalThis.fetch;

  /** The chat's session calls are canned; everything else goes to the real app. */
  function chatWith(body: string) {
    const inner = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
      const session = { id: "s1", title: "Chat", updatedAt: "2026-01-01T00:00:00Z" };
      if (path === "/api/command/sessions") return json({ sessions: [session] });
      if (path === "/api/command/sessions/s1") {
        return json({ session, messages: [{ id: "m1", speaker: "occupant", body, createdAt: "2026-01-01T00:00:00Z" }] });
      }
      if (path === "/api/work-map") sent.push(path);
      return inner(input, init);
    }) as typeof fetch;
  }

  const place = (props: Partial<Parameters<typeof HomeProforna>[0]> = {}) =>
    render(<HomeProforna place="docked" onAssist={() => {}} onMove={() => {}} onResize={() => {}} {...props} />);

  beforeEach(() => {
    stubBrowser();
    server = useRealApp();
    sent = [];
  });
  afterEach(() => {
    cleanup();
    server.close();
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
  });

  async function job() {
    await send("POST", "/api/work-map/roles", {
      kind: "job",
      title: "Support lead",
      organization: "Acme",
      startDate: "2024-01-01",
      isCurrent: true,
      achievements: ["Cut returns"],
    });
  }

  it("loads the jobs once for a story message and opens the editor from the button", async () => {
    await job();
    chatWith("help me turn cut returns into a story");
    place();
    const button = await screen.findByRole("button", { name: /Open story editor: Cut returns/ });
    expect(sent.length).toBe(1);
    await userEvent.click(button);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("The problem")).toBeTruthy();
  });

  it("keeps the editor open when a story is saved", async () => {
    await job();
    chatWith("help me turn cut returns into a story");
    place();
    const user = userEvent.setup({ delay: null });
    await user.click(await screen.findByRole("button", { name: /Open story editor: Cut returns/ }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByLabelText("The problem"));
    await user.paste("Returns were piling up.");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent.length).toBe(2));
    expect(await screen.findByText("Story · draft")).toBeTruthy();
    expect(screen.getByRole("dialog")).toBe(dialog);
  });

  it("doesn't read the jobs for a message that only mentions history", async () => {
    await job();
    chatWith("show my history");
    place();
    await screen.findByText("show my history");
    expect(sent.length).toBe(0);
  });
});
