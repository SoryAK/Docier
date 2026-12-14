import { useEffect, useRef, useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { FileInput } from "@astryxdesign/core/FileInput";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { BACKUP_FILE_TYPES } from "@core/backup-password";
import { RESTORE_EFFECTS, restoreProblem, restoreRefused } from "@core/restore-backup";
import { TextInput } from "@astryxdesign/core/TextInput";
import { openExportBackup } from "./backup-age";
import "./restore-backup.css";

/**
 * Puts a backup back. Every screen may be showing records the restore changed,
 * so once it's done the card says the backup is back, then fades out on its own
 * and `onRestored` reloads the app.
 * During first run there's nothing here yet to mix with or lose, so the window
 * says what will happen instead of how a backup merges with what's here.
 */
/** How long the card says the backup is back before it fades out and Docier reloads. */
export const RESTORED_NOTICE_MS = 3000;
const FADE_MS = 250;

export function RestoreBackup({
  onClose,
  onRestored,
  firstRun = false,
  initialFile = null,
}: {
  onClose: () => void;
  onRestored: () => void;
  firstRun?: boolean;
  /** A backup already chosen, such as a .docier file opened from File Explorer. */
  initialFile?: File | null;
}) {
  const [file, setFile] = useState<File | null>(initialFile);
  // A protected backup starts with Docier's lock mark; only then is a password asked for.
  const [locked, setLocked] = useState(false);
  const [password, setPassword] = useState("");
  // Each choice gets a number, so a slow read of an earlier file can't decide
  // whether the file chosen since needs a password.
  const choice = useRef(0);
  function choose(chosen: File | null) {
    const mine = ++choice.current;
    setFile(chosen);
    setError(null);
    setLocked(false);
    setPassword("");
    if (chosen) {
      void chosen
        .slice(0, 8)
        .arrayBuffer()
        .then((head) => {
          if (mine === choice.current) setLocked(new TextDecoder().decode(head) === "DOCLOCK1");
        })
        .catch(() => {});
    }
  }
  useEffect(() => {
    if (initialFile) choose(initialFile);
    // Only the file the window opened with; later choices go through the picker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [phase, setPhase] = useState<"pick" | "restoring" | "done">("pick");
  const [error, setError] = useState<string | null>(null);
  // A failure the server didn't refuse up front may have changed records, so leaving reloads.
  const [uncertain, setUncertain] = useState(false);
  const leave = uncertain ? onRestored : onClose;

  async function restore() {
    if (!file || phase !== "pick") return;
    setPhase("restoring");
    setError(null);
    let code: unknown;
    try {
      const form = new FormData();
      form.set("archive", file);
      if (locked) form.set("password", password);
      const response = await fetch("/api/portability/restore", { method: "POST", body: form });
      if (response.ok) {
        setPhase("done");
        return;
      }
      code = ((await response.json()) as { error?: unknown }).error;
    } catch {
      code = undefined;
    }
    setError(restoreProblem(code));
    // The server is the last word on whether the backup is protected.
    if (code === "password-required" || code === "password-wrong") setLocked(true);
    if (!restoreRefused(code)) setUncertain(true);
    setPhase("pick");
  }

  const done = phase === "done";
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!done) return;
    let reload: ReturnType<typeof setTimeout> | undefined;
    const fade = setTimeout(() => {
      setLeaving(true);
      reload = setTimeout(onRestored, FADE_MS);
    }, RESTORED_NOTICE_MS);
    return () => {
      clearTimeout(fade);
      clearTimeout(reload);
    };
    // onRestored is the caller's reload; a new function from a re-render is the same step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);
  return (
    <Dialog
      isOpen={!leaving}
      onOpenChange={(next) => {
        if (!next && phase === "pick") leave();
      }}
      purpose={phase === "pick" ? "form" : "required"}
      width={520}
      maxHeight="calc(100dvh - 2rem)"
      padding={0}
    >
      <Layout
        padding={4}
        height="auto"
        header={
          <DialogHeader
            title={done ? "Backup restored" : "Restore backup"}
            hasDivider
            onOpenChange={phase === "pick" ? () => leave() : undefined}
            style={{ paddingBottom: "0.75rem" }}
          />
        }
        content={
          <LayoutContent label="Restore backup">
            {done ? (
              <Text className="restore-backup-body" display="block" role="status">
                Your backup is back, with your career, profile and files.
              </Text>
            ) : (
              <VStack className="restore-backup-body" gap={3}>
                <FileInput
                  label="Backup file"
                  description="The .zip or .docier file you got from Back up Docier. Only restore a backup you made yourself."
                  mode="input"
                  accept={BACKUP_FILE_TYPES}
                  value={file}
                  placeholder="Choose a backup"
                  width="100%"
                  isDisabled={phase === "restoring"}
                  onChange={(next) => choose(Array.isArray(next) ? (next[0] ?? null) : next)}
                />
                {locked ? (
                  <TextInput
                    label="Backup password"
                    description="This backup is protected. Docier can't open it without the password it was exported with."
                    type="password"
                    autoComplete="off"
                    width="100%"
                    value={password}
                    isDisabled={phase === "restoring"}
                    onChange={(next) => {
                      setPassword(next);
                      setError(null);
                    }}
                  />
                ) : null}
                {firstRun ? (
                  <Text display="block">
                    Your career, profile and files come back from the backup, and you go straight to Home.
                  </Text>
                ) : (
                <>
                <ul className="restore-backup-effects">
                  {RESTORE_EFFECTS.map((effect) => (
                    <li key={effect}>{effect}</li>
                  ))}
                </ul>
                <Text display="block">
                  This can't be undone.{" "}
                  <a
                    href="/api/portability/export"
                    onClick={(event) => {
                      event.preventDefault();
                      openExportBackup();
                    }}
                  >
                    Export a backup of what's here now
                  </a>{" "}
                  first if you might want it back.
                </Text>
                </>
                )}
                {error ? <Banner status="error" title={error} container="section" collapsible={false} role="alert" /> : null}
              </VStack>
            )}
          </LayoutContent>
        }
        footer={
          // Once it's done there's nothing to choose: the card goes away on its own.
          done ? undefined : (
            <LayoutFooter hasDivider style={{ paddingTop: "0.75rem" }}>
              <HStack justify="end" gap={2}>
                <Button
                  label={uncertain ? "Close and reload" : "Cancel"}
                  variant="ghost"
                  isDisabled={phase === "restoring"}
                  onClick={leave}
                />
                <Button
                  label={phase === "restoring" ? "Restoring…" : "Restore"}
                  variant="primary"
                  isDisabled={!file || phase === "restoring"}
                  onClick={() => void restore()}
                />
              </HStack>
            </LayoutFooter>
          )
        }
      />
    </Dialog>
  );
}
