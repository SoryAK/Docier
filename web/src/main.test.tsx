import { act } from "react";
import { expect, it, vi } from "vitest";
import { stubBrowser } from "./test/app-fetch";

vi.mock("./App", () => ({ App: () => <p>Docier is open</p> }));

// Following the computer's dark setting turns text white on Docier's white cards.
it("stays light whatever the computer is set to", async () => {
  stubBrowser();
  document.documentElement.removeAttribute("data-theme");
  document.body.innerHTML = '<div id="root"></div>';
  await act(() => import("./main"));
  await vi.waitFor(() => expect(document.body.textContent).toContain("Docier is open"));
  expect(document.documentElement.getAttribute("data-theme")).toBe("light");
});
