import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssistantToggle } from "./AssistantPanel";

afterEach(cleanup);

describe("the top bar's assistant panel button", () => {
  it("is the only button, and opens or closes the panel", async () => {
    const user = userEvent.setup();
    const onAssist = vi.fn();
    const { rerender } = render(<AssistantToggle open={false} onAssist={onAssist} />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Open the assistant panel" }));
    expect(onAssist).toHaveBeenCalledWith("togglePanel");
    rerender(<AssistantToggle open onAssist={onAssist} />);
    expect(screen.getByRole("button", { name: "Close the assistant panel" }).getAttribute("aria-pressed")).toBe("true");
  });
});
