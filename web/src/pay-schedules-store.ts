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

/** A schedule saved or removed, numbered in the order its request started. */
type ScheduleChange = { order: number } & ({ saved: PaySchedule } | { removed: string });

// Shared by every open list: a change made in one reaches the others, even one opened while the request was on its way.
let started = 0;
const listeners = new Set<(change: ScheduleChange) => void>();
function announce(change: ScheduleChange) {
  for (const listener of [...listeners]) listener(change);
}

// A save that failed after its editor closed, kept here so leaving settings and coming back still shows it.
let lostNow: string | null = null;
const lostListeners = new Set<(lost: string | null) => void>();
function setLostEverywhere(lost: string | null) {
  lostNow = lost;
  for (const listener of [...lostListeners]) listener(lost);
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
  // The list couldn't be loaded, and none has been: say so rather than show an empty list.
  const [failed, setFailed] = useState(false);
  const [lost, setLost] = useState<string | null>(lostNow);
  useEffect(() => {
    setLost(lostNow);
    lostListeners.add(setLost);
    return () => {
      lostListeners.delete(setLost);
    };
  }, []);
  // Each load, and each change made here, takes a turn: only the newest may set the list, so an older answer never undoes a newer one.
  const turn = useRef(0);
  const live = useRef(true);
  // For each schedule, the newest save or removal shown so far: an older answer never replaces it, and other schedules' changes never block it.
  const shown = useRef(new Map<string, number>());

  const reload = useCallback(async () => {
    const mine = ++turn.current;
    const { ok, body } = await send("GET", "/api/pay-schedules");
    if (!live.current || mine !== turn.current) return;
    if (!ok) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setSchedules((body.schedules as PaySchedule[]) ?? []);
    setJobs((body.jobs as PayJob[]) ?? []);
    setChanges((body.changes as PaydayChange[]) ?? []);
    setLoaded(true);
  }, []);

  useEffect(() => {
    live.current = true;
    const hear = (change: ScheduleChange) => {
      const id = "saved" in change ? change.saved.id : change.removed;
      if ((shown.current.get(id) ?? 0) > change.order) return;
      shown.current.set(id, change.order);
      // Saved or removed is done: the list shows it now, even if reloading then fails, and a load that started before it is set aside.
      turn.current += 1;
      if ("saved" in change) {
        const schedule = change.saved;
        setSchedules((list) => byName([...list.filter((item) => item.id !== schedule.id), schedule]));
      } else {
        setSchedules((list) => list.filter((item) => item.id !== id));
        setJobs((list) => list.map((job) => (job.pay.payScheduleId === id ? { ...job, pay: { ...job.pay, payScheduleId: null } } : job)));
      }
      void reload();
    };
    listeners.add(hear);
    void reload();
    return () => {
      live.current = false;
      listeners.delete(hear);
    };
  }, [reload]);

  const save = useCallback(
    async (input: PayScheduleInput, id?: string): Promise<PayScheduleSaved> => {
      const order = ++started;
      const { ok, body } = id ? await send("PUT", `/api/pay-schedules/${encodeURIComponent(id)}`, input) : await send("POST", "/api/pay-schedules", input);
      if (!ok) return { ok: false, error: String(body.error ?? "failed") };
      const schedule = body.schedule as PaySchedule;
      announce({ order, saved: schedule });
      return { ok: true, schedule };
    },
    [],
  );

  const remove = useCallback(
    async (id: string): Promise<boolean> => {
      const order = ++started;
      const { ok } = await send("DELETE", `/api/pay-schedules/${encodeURIComponent(id)}`);
      if (!ok) return false;
      announce({ order, removed: id });
      return true;
    },
    [],
  );

  return { schedules, jobs, changes, loaded, failed: failed && !loaded, lost, setLost: setLostEverywhere, reload, save, remove };
}
