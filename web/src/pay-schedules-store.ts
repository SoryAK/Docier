import { useCallback, useEffect, useRef, useState } from "react";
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

/** Schedules in the order the server lists them: by name, ignoring case. */
function byName(list: PaySchedule[]): PaySchedule[] {
  return list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/** The occupant's pay schedules, every job's pay and the payday changes, with add, change and remove. */
export function usePaySchedules() {
  const [schedules, setSchedules] = useState<PaySchedule[]>([]);
  const [jobs, setJobs] = useState<PayJob[]>([]);
  const [changes, setChanges] = useState<PaydayChange[]>([]);
  const [loaded, setLoaded] = useState(false);
  // Each load, and each change made here, takes a turn: only the newest may set the list, so an older answer never undoes a newer one.
  const turn = useRef(0);
  const live = useRef(true);
  // Saves and removals in the order they started: an older one's answer never replaces a newer one's change.
  const mutation = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++turn.current;
    const { ok, body } = await send("GET", "/api/pay-schedules");
    if (!ok || !live.current || mine !== turn.current) return;
    setSchedules((body.schedules as PaySchedule[]) ?? []);
    setJobs((body.jobs as PayJob[]) ?? []);
    setChanges((body.changes as PaydayChange[]) ?? []);
    setLoaded(true);
  }, []);

  useEffect(() => {
    live.current = true;
    void reload();
    return () => {
      live.current = false;
    };
  }, [reload]);

  const save = useCallback(
    async (input: PayScheduleInput, id?: string): Promise<PayScheduleSaved> => {
      const mine = ++mutation.current;
      const { ok, body } = id ? await send("PUT", `/api/pay-schedules/${encodeURIComponent(id)}`, input) : await send("POST", "/api/pay-schedules", input);
      if (!ok) return { ok: false, error: String(body.error ?? "failed") };
      const schedule = body.schedule as PaySchedule;
      // Saved is saved: the list shows it now, even if reloading it then fails, unless a newer change has started since.
      if (mine === mutation.current) {
        turn.current += 1;
        setSchedules((list) => byName([...list.filter((item) => item.id !== schedule.id), schedule]));
      }
      await reload();
      return { ok: true, schedule };
    },
    [reload],
  );

  const remove = useCallback(
    async (id: string): Promise<boolean> => {
      const mine = ++mutation.current;
      const { ok } = await send("DELETE", `/api/pay-schedules/${encodeURIComponent(id)}`);
      if (!ok) return false;
      // Removed is removed: it leaves the list, and its jobs' links, now, even if reloading then fails.
      if (mine === mutation.current) {
        turn.current += 1;
        setSchedules((list) => list.filter((item) => item.id !== id));
        setJobs((list) => list.map((job) => (job.pay.payScheduleId === id ? { ...job, pay: { ...job.pay, payScheduleId: null } } : job)));
      }
      await reload();
      return true;
    },
    [reload],
  );

  return { schedules, jobs, changes, loaded, reload, save, remove };
}
