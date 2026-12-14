import { useEffect, useRef, useState } from "react";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type { ScheduleFeed } from "@core/home-schedule";

const NEW_PLAN = "__new-plan__";

/** The error banner every schedule form shows inside its dialog. */
export function FormError({ message }: { message: string | null }) {
  return message ? <Banner status="error" title={message} container="section" collapsible={false} role="alert" /> : null;
}

/** The Remove confirmation every schedule form uses. */
export function RemoveConfirm({
  title,
  isOpen,
  onClose,
  onRemove,
}: {
  title: string;
  isOpen: boolean;
  onClose: () => void;
  onRemove: () => void;
}) {
  return (
    <AlertDialog
      isOpen={isOpen}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={title}
      description="This cannot be undone."
      actionLabel="Remove"
      onAction={onRemove}
    />
  );
}

type TaskRecord = ScheduleFeed["plans"][number]["tasks"][number];

function findTask(feed: ScheduleFeed, taskId: string): { plan: ScheduleFeed["plans"][number]; task: TaskRecord } | null {
  for (const plan of feed.plans) {
    const task = plan.tasks.find((item) => item.id === taskId);
    if (task) return { plan, task };
  }
  return null;
}

/** Adds a task, or changes one. The same fields do both. */
export function TaskForm({
  feed,
  editing,
  planId,
  isOpen,
  onClose,
  onSaved,
}: {
  feed: ScheduleFeed;
  editing: { taskId: string } | null;
  planId?: string;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const found = editing ? findTask(feed, editing.taskId) : null;
  const choices = feed.plans.filter((plan) => plan.status !== "completed");
  const fixedPlan = found?.plan ?? (planId ? feed.plans.find((plan) => plan.id === planId) : undefined) ?? null;

  const [title, setTitle] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [done, setDone] = useState(false);
  const [plan, setPlan] = useState(NEW_PLAN);
  const [planTitle, setPlanTitle] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  // A plan made by an earlier Save that did not finish. A retry adds to it.
  const [createdPlan, setCreatedPlan] = useState<{ id: string; title: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTitle(found?.task.title ?? "");
    setDueOn(found?.task.due_on ?? "");
    setDone(found?.task.status === "done");
    setPlan(choices[0]?.id ?? NEW_PLAN);
    setPlanTitle("");
    setMessage(null);
    setRemoving(false);
    setCreatedPlan(null);
    busy.current = false;
    setSaving(false);
    // Reset when the form opens, or opens on another task.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editing?.taskId]);

  function release() {
    busy.current = false;
    setSaving(false);
  }

  async function save() {
    if (busy.current) return;
    if (!title.trim()) {
      setMessage("Give the task a title.");
      return;
    }
    busy.current = true;
    setSaving(true);
    try {
      if (found) {
        const status = done ? "done" : found.task.status === "done" ? "todo" : found.task.status;
        const response = await fetch(`/api/tasks/${found.task.id}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: title.trim(), dueOn, status }),
        });
        if (!response.ok) throw new Error("save failed");
      } else {
        let target = fixedPlan?.id ?? createdPlan?.id ?? plan;
        if (target === NEW_PLAN) {
          if (!planTitle.trim()) {
            setMessage("Give the new plan a title.");
            release();
            return;
          }
          const made = await fetch("/api/plans", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ title: planTitle.trim(), outcome: "", horizon: "90 days" }),
          });
          if (!made.ok) throw new Error("plan failed");
          target = ((await made.json()) as { plan: { id: string } }).plan.id;
          setCreatedPlan({ id: target, title: planTitle.trim() });
        }
        const response = await fetch(`/api/plans/${target}/tasks`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: title.trim(), dueOn }),
        });
        if (!response.ok) throw new Error("save failed");
      }
    } catch {
      setMessage("Could not save that task.");
      release();
      return;
    }
    // Stay guarded until the form opens again: the dialog may still be on screen while it closes.
    onClose();
    onSaved();
  }

  async function remove() {
    if (!found || busy.current) return;
    setRemoving(false);
    busy.current = true;
    setSaving(true);
    try {
      const response = await fetch(`/api/tasks/${found.task.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("remove failed");
    } catch {
      setMessage("Could not remove that task.");
      release();
      return;
    }
    // Stay guarded until the form opens again: the dialog may still be on screen while it closes.
    onClose();
    onSaved();
  }

  const planOptions = [...choices.map((item) => ({ value: item.id, label: item.title })), { value: NEW_PLAN, label: "New plan…" }];

  return (
    <>
      <Dialog
        isOpen={isOpen}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        width={440}
        purpose="form"
      >
        <Layout
          padding={4}
          header={<DialogHeader title={found ? "Edit task" : "New task"} onOpenChange={onClose} hasDivider={false} />}
          content={
            <LayoutContent label="Task">
              <VStack gap={3}>
                <FormError message={message} />
                <TextInput label="Title" isRequired value={title} onChange={setTitle} />
                <div className="sched-field">
                  <label htmlFor="task-due-on">Due date</label>
                  <input id="task-due-on" type="date" value={dueOn} aria-describedby="task-due-note" onChange={(event) => setDueOn(event.target.value)} />
                  <small id="task-due-note">A task without a due date won't appear on the schedule.</small>
                </div>
                {fixedPlan || createdPlan ? (
                  <VStack gap={1}>
                    <span>Plan</span>
                    <span>{fixedPlan?.title ?? createdPlan?.title}</span>
                  </VStack>
                ) : (
                  <>
                    <Selector label="Plan" value={plan} onChange={setPlan} options={planOptions} />
                    {plan === NEW_PLAN ? <TextInput label="Plan title" value={planTitle} onChange={setPlanTitle} /> : null}
                  </>
                )}
                {found ? <CheckboxInput label="Done" value={done} onChange={setDone} /> : null}
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack gap={2} vAlign="center">
                {found ? <Button label="Remove" variant="secondary" isDisabled={saving} onClick={() => setRemoving(true)} /> : null}
                <Button label="Cancel" variant="secondary" isDisabled={saving} onClick={onClose} />
                <Button label="Save" variant="primary" isDisabled={saving} onClick={() => void save()} />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
      <RemoveConfirm
        title={`Remove the task "${found?.task.title ?? ""}"?`}
        isOpen={removing}
        onClose={() => setRemoving(false)}
        onRemove={() => void remove()}
      />
    </>
  );
}
