import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { backupPasswordProblem } from "@core/backup-password";
import { exportBackup, useExportBackupOpen } from "./backup-age";
import "./restore-backup.css";

/**
 * Makes a backup to keep or send somewhere. A password is offered, and on,
 * because the file holds the whole career; turning it off gives a plain zip.
 */
export function ExportBackup({ onClose }: { onClose: () => void }) {
  const [protect, setProtect] = useState(true);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    if (busy) return;
    const wrong = protect ? backupPasswordProblem(password, again) : null;
    setProblem(wrong);
    if (wrong) return;
    setBusy(true);
    const made = await exportBackup(fetch, protect ? password : undefined);
    setBusy(false);
    if (made) onClose();
    else setProblem("The backup couldn't be made. Check that Docier is still running, then try again.");
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      purpose="form"
      width={480}
      maxHeight="calc(100dvh - 2rem)"
      padding={0}
    >
      <Layout
        padding={4}
        height="auto"
        header={<DialogHeader
            title="Back up Docier"
            hasDivider
            onOpenChange={busy ? undefined : () => onClose()}
            style={{ paddingBottom: "0.75rem" }}
          />}
        content={
          <LayoutContent label="Back up Docier">
            <form
              id="export-backup"
              onSubmit={(event) => {
                event.preventDefault();
                void run();
              }}
            >
              <VStack className="restore-backup-body" gap={3}>
                <Text display="block">
                  A backup holds your whole career: profile, jobs, contacts and their messages, documents and files.
                </Text>
                <Switch
                  label="Protect with a password"
                  value={protect}
                  onChange={(checked) => {
                    setProtect(checked);
                    setProblem(null);
                  }}
                />
                {protect ? (
                  <>
                    <TextInput
                      label="Password"
                      type="password"
                      autoComplete="new-password"
                      width="100%"
                      value={password}
                      isDisabled={busy}
                      onChange={(next) => {
                        setPassword(next);
                        setProblem(null);
                      }}
                    />
                    <TextInput
                      label="Type it again"
                      type="password"
                      autoComplete="new-password"
                      width="100%"
                      value={again}
                      isDisabled={busy}
                      onChange={(next) => {
                        setAgain(next);
                        setProblem(null);
                      }}
                    />
                    <Text display="block" color="secondary">
                      Docier can't recover this password. Without it, the backup can't be opened.
                    </Text>
                  </>
                ) : (
                  <Text display="block" color="secondary">
                    Anyone who gets this file can read everything in it. Keep it somewhere private.
                  </Text>
                )}
                {problem ? <Banner status="error" title={problem} container="section" collapsible={false} role="alert" /> : null}
              </VStack>
            </form>
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider style={{ paddingTop: "0.75rem" }}>
            <HStack justify="end" gap={2}>
              <Button label="Cancel" variant="secondary" isDisabled={busy} onClick={onClose} />
              <Button label={busy ? "Exporting" : "Export"} variant="primary" isDisabled={busy} onClick={() => void run()} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

/** Opens the window whenever export is asked for, from the menu, the account row or the status bar. */
export function ExportBackupHost() {
  const [open, close] = useExportBackupOpen();
  return open ? <ExportBackup onClose={close} /> : null;
}
