import { useEffect, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { ClockIcon } from "@heroicons/react/24/outline";
import type { HomeSettings } from "@core/home-settings";
import { SettingsCard, SettingsRow, SettingsStatus } from "./SettingsRows";

// No min, max or integer-only: the field would quietly change 25 to 24 before the server could refuse it.
const CONTROL_WIDTH = 120;

/** Settings, Home: the rest minimum the Schedule card warns under. */
export function HomeScheduleSettings({ onSaved }: { onSaved?: () => void }) {
  const [hours, setHours] = useState<number | null>(null);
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
        body: JSON.stringify({ restMinimumHours: hours }),
      });
      const body = (await response.json()) as { error?: string; settings?: HomeSettings };
      if (!response.ok || !body.settings) {
        setError(body.error ?? "Could not save Home settings.");
        return;
      }
      setHours(body.settings.restMinimumHours);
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
                isDisabled={!loaded}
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
    </VStack>
  );
}
