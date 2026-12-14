import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { useCareerGroups } from "./use-career-groups";

let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
});
afterEach(() => {
  cleanup();
  server.close();
});

function Shown({ active }: { active: boolean }) {
  return <p data-testid="groups">{useCareerGroups(active).join(",")}</p>;
}

const setGroup = (id: string, careerGroup: string) =>
  fetch(`/api/work-map/roles/${id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ careerGroup }) });

describe("the groups in use", () => {
  it("loads again each time it becomes active, so new and cleared groups show", async () => {
    const id = await server.addRole("Giants Direct");
    await setGroup(id, "Care");
    const { rerender } = render(<Shown active />);
    await waitFor(() => expect(screen.getByTestId("groups").textContent).toBe("Care"));

    rerender(<Shown active={false} />);
    await setGroup(id, "Technical");
    rerender(<Shown active />);
    await waitFor(() => expect(screen.getByTestId("groups").textContent).toBe("Technical"));

    rerender(<Shown active={false} />);
    await setGroup(id, "");
    rerender(<Shown active />);
    await waitFor(() => expect(screen.getByTestId("groups").textContent).toBe(""));
  });
});
