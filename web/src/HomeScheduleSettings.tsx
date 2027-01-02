import { useEffect, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { ClockIcon, GlobeAltIcon } from "@heroicons/react/24/outline";
import type { TimeFormat } from "@core/clock";
import type { HomeSettings } from "@core/home-settings";
import { PaySchedulesSettings } from "./PaySchedulesSettings";
import { SettingsCard, SettingsRow, SettingsStatus } from "./SettingsRows";
import { useSetTimeFormat } from "./time-format";

// No min, max or integer-only: the field would quietly change 25 to 24 before the server could refuse it.
const CONTROL_WIDTH = 120;

/** Settings, Home: how times read across the app, the rest minimum the Schedule card warns under, and the pay schedules its paydays come from. */
export function HomeScheduleSettings({ onSaved }: { onSaved?: () => void }) {
  const [hours, setHours] = useState<number | null>(null);
  const [timeFormat, setTimeFormat] = useState<TimeFormat>("24h");
  const shareTimeFormat = useSetTimeFormat();
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    void fetch("/api/home-settings")
      .then(async (response) => {
        const body = (await response.json()) as { settings?: HomeSettings };
        if (!body.settings) return;
        setHours(body.settings.restMinimumHours);
        setTimeFormat(body.settings.timeFormat);
        setLoaded(true);
      })
      .catch(() => setError("Could not load Home settings."));
  }, []);

  async function save() {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch("/api/home-settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ restMinimumHours: hours, timeFormat }),
      });
      const body = (await response.json()) as { error?: string; settings?: HomeSettings };
      if (!response.ok || !body.settings) {
        setError(body.error ?? "Could not save Home settings.");
        return;
      }
      setHours(body.settings.restMinimumHours);
      setTimeFormat(body.settings.timeFormat);
      shareTimeFormat(body.settings.timeFormat);
      setMessage("Saved.");
      onSaved?.();
    } catch {
      setError("Could not save Home settings.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <VStack gap={5}>
      <SettingsCard title="Time">
        <SettingsRow
          title="Time format"
          icon={GlobeAltIcon}
          description="How times read across Docier, such as shifts and when things were saved."
          control={
            <SegmentedControl
              label="Time format"
              size="sm"
              value={timeFormat}
              // Held while saving: the saved value comes back and would replace a later change.
              isDisabled={busy || !loaded}
              onChange={(value) => setTimeFormat(value === "12h" ? "12h" : "24h")}
            >
              <SegmentedControlItem value="24h" label="24-hour (19:00)" />
              <SegmentedControlItem value="12h" label="12-hour (7 PM)" />
            </SegmentedControl>
          }
        />
      </SettingsCard>
      <SettingsCard title="Schedule">
        <SettingsRow
          title="Warn when rest between shifts is under"
          icon={ClockIcon}
          description="0 turns the warning off."
          control={
            <HStack gap={2} align="center">
              <NumberInput
                label="Warn when rest between shifts is under"
                isLabelHidden
                size="sm"
                width={CONTROL_WIDTH}
                step={1}
                hasClear
                value={hours}
                isDisabled={busy || !loaded}
                onChange={(value) => setHours(typeof value === "number" ? value : null)}
              />
              <Text type="supporting" color="secondary">
                hours
              </Text>
            </HStack>
          }
        />
      </SettingsCard>
      <SettingsStatus message={message} error={error} />
      <HStack>
        <Button
          label={busy ? "Saving…" : "Save"}
          variant="primary"
          size="sm"
          isDisabled={busy || !loaded}
          onClick={() => void save()}
        />
      </HStack>
      {/* After Save: a pay schedule is kept the moment it is changed, so Save is not for it. */}
      <PaySchedulesSettings onChanged={onSaved} />
    </VStack>
  );
}
