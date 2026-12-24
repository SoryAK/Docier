import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { useShifts } from "./use-shifts";

let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
});
afterEach(() => {
  cleanup();
  server.close();
});

function Shown({ refreshKey }: { refreshKey: number }) {
  return <p data-testid="shifts">{useShifts(refreshKey).length}</p>;
}

async function oneShift() {
  const id = await server.addRole("Penn Medicine");
  const json = { "content-type": "application/json" };
  await fetch(`/api/work-map/roles/${id}`, { method: "PUT", headers: json, body: JSON.stringify({ isCurrent: true }) });
  await fetch(`/api/work-map/roles/${id}/work-setup`, {
    method: "PUT",
    headers: json,
    body: JSON.stringify({ shifts: [{ name: "Night", start: "19:00", end: "07:00" }] }),
  });
  const added = await fetch(`/api/roles/${id}/shifts`, {
    method: "POST",
    headers: json,
    body: JSON.stringify({ day: "2026-12-15", start: "19:00", end: "07:00", name: "Night", note: "" }),
  });
  if (added.status !== 201) throw new Error(await added.text());
}

describe("the shifts", () => {
  it("shows none when a reload can't reach the app, rather than the shifts it had", async () => {
    await oneShift();
    const { rerender } = render(<Shown refreshKey={1} />);
    await waitFor(() => expect(screen.getByTestId("shifts").textContent).toBe("1"));
    server.failWhen((method, path) => method === "GET" && path === "/api/shifts");
    rerender(<Shown refreshKey={2} />);
    await waitFor(() => expect(screen.getByTestId("shifts").textContent).toBe("0"));
  });

  it("shows none when a reload is refused, rather than the shifts it had", async () => {
    await oneShift();
    const { rerender } = render(<Shown refreshKey={1} />);
    await waitFor(() => expect(screen.getByTestId("shifts").textContent).toBe("1"));
    const inner = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      input === "/api/shifts" ? new Response("{}", { status: 500 }) : inner(input, init)) as typeof fetch;
    rerender(<Shown refreshKey={2} />);
    await waitFor(() => expect(screen.getByTestId("shifts").textContent).toBe("0"));
  });
});

function ForRole({ role, refreshKey }: { role: string; refreshKey: number }) {
  return <p data-testid="shifts">{useShifts(`${role}:${refreshKey}`, role).length}</p>;
}

describe("the shifts of one job", () => {
  it("keeps the shifts it had when a refresh for the same job can't reach the app", async () => {
    await oneShift();
    const { rerender } = render(<ForRole role="r1" refreshKey={1} />);
    await waitFor(() => expect(screen.getByTestId("shifts").textContent).toBe("1"));
    let failed = false;
    server.failWhen((method, path) => {
      const hit = method === "GET" && path === "/api/shifts";
      if (hit) failed = true;
      return hit;
    });
    rerender(<ForRole role="r1" refreshKey={2} />);
    await waitFor(() => expect(failed).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId("shifts").textContent).toBe("1");
  });

  it("shows none when the read for another job fails, rather than the shifts it had", async () => {
    await oneShift();
    const { rerender } = render(<ForRole role="r1" refreshKey={1} />);
    await waitFor(() => expect(screen.getByTestId("shifts").textContent).toBe("1"));
    server.failWhen((method, path) => method === "GET" && path === "/api/shifts");
    rerender(<ForRole role="r2" refreshKey={1} />);
    await waitFor(() => expect(screen.getByTestId("shifts").textContent).toBe("0"));
  });
});
