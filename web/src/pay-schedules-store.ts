import { useCallback, useEffect, useState } from "react";
import type { PayJob } from "@core/pay-jobs";
import type { PaySchedule } from "@core/pay-schedule";
import type { PaydayChange } from "@core/payday-changes";

export type PayScheduleInput = Omit<PaySchedule, "id" | "createdAt">;
export type PayScheduleSaved = { ok: true; schedule: PaySchedule } | { ok: false; error: string };

async function send(method: string, path: string, body?: unknown): Promise<{ ok: boolean; body: Record<string, unknown> }> {
  try {
    const response = await fetch(path, {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { ok: response.ok, body: (await response.json().catch(() => ({}))) as Record<string, unknown> };
  } catch {
    // Offline or the app stopped: say it failed, so nothing waits forever.
    return { ok: false, body: {} };
  }
}

export type PaydayChangeSaved = { ok: true; change: PaydayChange } | { ok: false; error: string };

/** Adds a payday change, or changes the one with `id`. */
export async function savePaydayChange(input: Record<string, unknown>, id?: string): Promise<PaydayChangeSaved> {
  const { ok, body } = id ? await send("PUT", `/api/payday-changes/${encodeURIComponent(id)}`, input) : await send("POST", "/api/payday-changes", input);
  return ok ? { ok: true, change: body.change as PaydayChange } : { ok: false, error: String(body.error ?? "failed") };
}

/** Removes a payday change, putting its paydays back as the schedule makes them. */
export async function removePaydayChange(id: string): Promise<boolean> {
  return (await send("DELETE", `/api/payday-changes/${encodeURIComponent(id)}`)).ok;
}

/** The occupant's pay schedules, every job's pay and the payday changes, with add, change and remove. */
export function usePaySchedules() {
  const [schedules, setSchedules] = useState<PaySchedule[]>([]);
  const [jobs, setJobs] = useState<PayJob[]>([]);
  const [changes, setChanges] = useState<PaydayChange[]>([]);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    const { ok, body } = await send("GET", "/api/pay-schedules");
    if (!ok) return;
    setSchedules((body.schedules as PaySchedule[]) ?? []);
    setJobs((body.jobs as PayJob[]) ?? []);
    setChanges((body.changes as PaydayChange[]) ?? []);
    setLoaded(true);
  }, []);

  useEffect(() => {
    let live = true;
    void send("GET", "/api/pay-schedules").then(({ ok, body }) => {
      if (!live || !ok) return;
      setSchedules((body.schedules as PaySchedule[]) ?? []);
      setJobs((body.jobs as PayJob[]) ?? []);
      setChanges((body.changes as PaydayChange[]) ?? []);
      setLoaded(true);
    });
    return () => {
      live = false;
    };
  }, []);

  const save = useCallback(
    async (input: PayScheduleInput, id?: string): Promise<PayScheduleSaved> => {
      const { ok, body } = id ? await send("PUT", `/api/pay-schedules/${encodeURIComponent(id)}`, input) : await send("POST", "/api/pay-schedules", input);
      if (!ok) return { ok: false, error: String(body.error ?? "failed") };
      await reload();
      return { ok: true, schedule: body.schedule as PaySchedule };
    },
    [reload],
  );

  const remove = useCallback(
    async (id: string): Promise<boolean> => {
      const { ok } = await send("DELETE", `/api/pay-schedules/${encodeURIComponent(id)}`);
      if (ok) await reload();
      return ok;
    },
    [reload],
  );

  return { schedules, jobs, changes, loaded, reload, save, remove };
}
