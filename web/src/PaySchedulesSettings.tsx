import { useRef, useState } from "react";
import { Text } from "@astryxdesign/core/Text";
import { BanknotesIcon } from "@heroicons/react/24/outline";
import { jobName } from "@core/pay-jobs";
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
  // The editor open now, for a save or removal that finishes after the occupant has moved on.
  const boxNow = useRef(box);
  boxNow.current = box;
  // A save that failed after its editor closed, so its own message had nowhere to show. Kept by the store, so it is still here after settings are left and opened again.
  const { lost, setLost } = store;

  function usedBy(schedule: PaySchedule): string {
    const names = store.jobs.filter((job) => job.pay.payScheduleId === schedule.id).map((job) => jobName(job));
    // Until the jobs have loaded, which of them use it isn't known.
    const usage = !store.loaded ? "usage not loaded yet" : names.length > 0 ? `used by ${names.join(", ")}` : "no job uses it";
    return `${payScheduleKindText(schedule)} · ${usage}`;
  }

  function done() {
    setBox(null);
    setLost(null);
    onChanged?.();
  }

  // Saved after its editor closed: Schedule hears of it, and whatever is open now stays open.
  const savedAfterClose = () => onChanged?.();
  const failedAfterClose = (label: string) => (name: string) => setLost(label.replace("{name}", name));

  const rows = store.schedules.map((schedule) => {
    if (box && box.kind !== "new" && box.id === schedule.id) {
      return (
        <div key={schedule.id} className="pay-sched-settings-box">
          {box.kind === "edit" ? (
            <PayScheduleFields
              schedule={schedule}
              others={store.schedules}
              onSave={store.save}
              onSaved={done}
              onCancel={() => setBox(null)}
              onSavedAfterClose={savedAfterClose}
              onFailedAfterClose={failedAfterClose(`Changes to ${schedule.name} weren't saved. Open its Edit to try again.`)}
            />
          ) : (
            <RemovePayScheduleAsk
              schedule={schedule}
              jobs={store.jobs}
              usageKnown={store.loaded}
              onRemove={async () => {
                const ok = await store.remove(schedule.id);
                if (ok) {
                  // Only this removal's own question closes; an editor opened since stays.
                  const open = boxNow.current;
                  if (open && open.kind === "remove" && open.id === schedule.id) setBox(null);
                  onChanged?.();
                }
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
        {store.failed ? (
          <div className="pay-sched-settings-empty" role="alert">
            <Text type="supporting" color="secondary">
              Your pay schedules couldn't be loaded.
            </Text>{" "}
            <button type="button" className="pay-sched-link" onClick={() => void store.reload()}>
              Try again
            </button>
          </div>
        ) : null}
        {lost ? (
          <div className="pay-sched-settings-empty" role="alert">
            <Text type="supporting" color="secondary">
              {lost}
            </Text>
          </div>
        ) : null}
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
            <PayScheduleFields
              others={store.schedules}
              onSave={store.save}
              onSaved={done}
              onCancel={() => setBox(null)}
              onSavedAfterClose={savedAfterClose}
              onFailedAfterClose={failedAfterClose("The new pay schedule {name} wasn't saved. Open New pay schedule… to try again.")}
            />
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
