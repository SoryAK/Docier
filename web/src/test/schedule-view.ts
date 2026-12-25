import { expect } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/** Picks Week, Month or Year from the Schedule card's view menu. */
export async function chooseView(region: HTMLElement, view: "Week" | "Month" | "Year") {
  const user = userEvent.setup();
  await user.click(within(region).getByRole("button", { name: /^View: / }));
  await user.click(await screen.findByRole("menuitemradio", { name: view }));
}

/**
 * Waits for the Schedule card's first load: Add turns on once there is a schedule to add to.
 * Add stays on through later reloads, so this does not wait for a refresh after that.
 */
export async function scheduleFirstLoaded(scope?: HTMLElement) {
  const { waitFor } = await import("@testing-library/react");
  const where = scope ? within(scope) : screen;
  await waitFor(() => expect((where.getByRole("button", { name: "Add to schedule" }) as HTMLButtonElement).disabled).toBe(false));
}
