import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/** Picks Week, Month or Year from the Schedule card's view menu. */
export async function chooseView(region: HTMLElement, view: "Week" | "Month" | "Year") {
  const user = userEvent.setup();
  await user.click(within(region).getByRole("button", { name: /^View: / }));
  await user.click(await screen.findByRole("menuitemradio", { name: view }));
}
