import { useRef, useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { TextArea } from "@astryxdesign/core/TextArea";
import { VStack } from "@astryxdesign/core/VStack";
import { formatHistoryPeriod } from "@core/career-history";
import type { HomeNextStep, HomeNextStepKind } from "@core/home-next-steps";
import type { WorkMapRole } from "@core/work-map";
import "./home-workspace.css";

/** The kinds this dialog walks; the others open the role. */
export const DIALOG_KINDS: HomeNextStepKind[] = ["story", "skills"];

type Field = {
  label: string;
  description?: string;
  /** What the role would save, or null while the answer is blank. */
  ready: (text: string) => boolean;
  save: (roleId: string, text: string) => Promise<boolean>;
};

async function putDetails(roleId: string, body: Record<string, unknown>): Promise<boolean> {
  try {
    const response = await fetch(`/api/work-map/roles/${encodeURIComponent(roleId)}/details`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return response.ok;
  } catch {
    return false;
  }
}

const FIELDS: Partial<Record<HomeNextStepKind, Field>> = {
  story: {
    label: "What you did",
    ready: (text) => text.trim() !== "",
    save: (roleId, text) => putDetails(roleId, { summary: text.trim() }),
  },
  skills: {
    label: "Skills",
    description: "Separate them with commas.",
    ready: (text) => splitSkills(text).length > 0,
    save: (roleId, text) => putDetails(roleId, { skills: splitSkills(text) }),
  },
};

function splitSkills(text: string): string[] {
  return text
    .split(",")
    .map((skill) => skill.trim())
    .filter(Boolean);
}

/** Walks a step's roles one at a time, saving each answer where Role settings keeps it. */
export function StepDialog({
  step,
  roles,
  onSaved,
  onClose,
}: {
  step: HomeNextStep;
  roles: WorkMapRole[];
  onSaved: () => void;
  onClose: () => void;
}) {
  // The walk keeps the list it opened with, even as Home reloads and the step shrinks.
  const walk = useRef(step.roleIds).current;
  const title = useRef(step.label).current;
  const field = FIELDS[step.kind];
  const [index, setIndex] = useState(0);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const role = roles.find((item) => item.id === walk[index]);

  function next() {
    setText("");
    setError("");
    if (index + 1 >= walk.length) onClose();
    else setIndex(index + 1);
  }

  async function save() {
    if (!field || !role || saving || !field.ready(text)) return;
    setSaving(true);
    setError("");
    const ok = await field.save(role.id, text);
    setSaving(false);
    if (!ok) {
      setError("That couldn't be saved. Try again.");
      return;
    }
    onSaved();
    next();
  }

  if (!field || !role) return null;
  const name = role.title || role.organization;
  const period = formatHistoryPeriod(role.startDate, role.endDate, role.isCurrent);
  const where = [role.organization, period].filter(Boolean).join(" · ");
  const blocked = saving || !field.ready(text);

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      width={520}
      purpose="form"
    >
      <Layout
        padding={4}
        header={<DialogHeader title={title} onOpenChange={onClose} hasDivider={false} />}
        content={
          <LayoutContent label={title}>
            <VStack gap={3}>
              <div
                className="step-dialog-bar"
                role="progressbar"
                aria-label="Roles done"
                aria-valuemin={1}
                aria-valuemax={walk.length}
                aria-valuenow={index + 1}
              >
                <span style={{ width: `${((index + 1) / walk.length) * 100}%` }} />
              </div>
              <p className="step-dialog-progress">
                {index + 1} of {walk.length} · {name}
              </p>
              {where ? <p className="step-dialog-where">{where}</p> : null}
              {error ? <Banner status="error" title={error} container="section" collapsible={false} role="alert" /> : null}
              <TextArea key={role.id} label={field.label} description={field.description} value={text} onChange={setText} />
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} vAlign="center" hAlign="between">
              <Button label="Done for now" variant="ghost" onClick={onClose} />
              <HStack gap={2} vAlign="center">
                <Button label="Skip" variant="secondary" isDisabled={saving} onClick={next} />
                <Button label="Save and next" variant="primary" isDisabled={blocked} onClick={() => void save()} />
              </HStack>
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
