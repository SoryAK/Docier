import { useState } from "react";
import { Text } from "@astryxdesign/core/Text";
import { BanknotesIcon } from "@heroicons/react/24/outline";
import { payScheduleKindText, type PaySchedule } from "@core/pay-schedule";
import { PayScheduleFields, RemovePayScheduleAsk } from "./PayScheduleBox";
import { usePaySchedules } from "./pay-schedules-store";
import { SettingsCard, SettingsRow } from "./SettingsRows";

type Box = { kind: "new" } | { kind: "edit" | "remove"; id: string } | null;

/**
 * Settings, Home: the pay schedules, each with the jobs it pays, to add, change
 * or remove where Schedule's paydays come from. Each change is kept at once,
 * as it is in a job's pay settings.
 */
export function PaySchedulesSettings({ onChanged }: { onChanged?: () => void }) {
  const store = usePaySchedules();
  const [box, setBox] = useState<Box>(null);

  function usedBy(schedule: PaySchedule): string {
    const names = store.jobs.filter((job) => job.pay.payScheduleId === schedule.id).map((job) => job.title);
    return `${payScheduleKindText(schedule)} · ${names.length > 0 ? `used by ${names.join(", ")}` : "no job uses it"}`;
  }

  function done() {
    setBox(null);
    onChanged?.();
  }

  const rows = store.schedules.map((schedule) => {
    if (box && box.kind !== "new" && box.id === schedule.id) {
      return (
        <div key={schedule.id} className="pay-sched-settings-box">
          {box.kind === "edit" ? (
            <PayScheduleFields schedule={schedule} others={store.schedules} onSave={store.save} onSaved={done} onCancel={() => setBox(null)} />
          ) : (
            <RemovePayScheduleAsk
              schedule={schedule}
              jobs={store.jobs}
              onRemove={async () => {
                const ok = await store.remove(schedule.id);
                if (ok) done();
                return ok;
              }}
              onKeep={() => setBox(null)}
            />
          )}
        </div>
      );
    }
    return (
      <SettingsRow
        key={schedule.id}
        title={schedule.name}
        icon={BanknotesIcon}
        description={usedBy(schedule)}
        control={
          <div className="pay-sched-links">
            <button type="button" className="pay-sched-link" aria-label={`Edit ${schedule.name}`} onClick={() => setBox({ kind: "edit", id: schedule.id })}>
              Edit
            </button>
            <button type="button" className="pay-sched-link is-danger" aria-label={`Remove ${schedule.name}`} onClick={() => setBox({ kind: "remove", id: schedule.id })}>
              Remove
            </button>
          </div>
        }
      />
    );
  });

  return (
    <section aria-label="Pay schedules">
      <SettingsCard title="Pay schedules">
        {store.loaded && store.schedules.length === 0 && box?.kind !== "new" ? (
          <div className="pay-sched-settings-empty">
            <Text type="supporting" color="secondary">
              No pay schedules yet. A job's pay settings can pick one once it's here.
            </Text>
          </div>
        ) : null}
        {rows}
        <div className="pay-sched-settings-box">
          {box?.kind === "new" ? (
            <PayScheduleFields others={store.schedules} onSave={store.save} onSaved={done} onCancel={() => setBox(null)} />
          ) : (
            <button type="button" className="pay-sched-link" onClick={() => setBox({ kind: "new" })}>
              New pay schedule…
            </button>
          )}
        </div>
      </SettingsCard>
    </section>
  );
}
