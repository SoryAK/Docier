import { useEffect, useRef, useState } from "react";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import {
  DropdownMenu,
  DropdownMenuDivider,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@astryxdesign/core/DropdownMenu";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { PanelBottom, PanelsLeftBottom } from "lucide-react";
import { DEFAULT_HOME_LAYOUT, HOME_PANELS, HOME_PANEL_NAMES } from "@core/home-panels";
import { closedPanels, sameLayout, setFill, showPanel, toggleBottom } from "@core/workspace-layout";
import { layoutName, SAVED_NAME_MAX, type SavedNameError } from "@core/workspace-saved";
import { newGroupId, useHomeLayout } from "./home-panels-store";
import { useSavedLayouts } from "./home-layouts-store";
import "./home-workspace.css";

const NAME_ERROR: Record<SavedNameError | "not-found", string> = {
  "name-required": "Give the layout a name.",
  "name-too-long": `Keep the name to ${SAVED_NAME_MAX} characters.`,
  "name-default": "Default is Home's own layout. Pick another name.",
  "name-taken": "", // Filled with the name it clashes with.
  "not-found": "That layout is gone. It may have been removed in another window.",
};
/** Why a name won't do. A taken name is named as the occupant saved it. */
const errorText = (error: SavedNameError | "not-found", name: string, list: { name: string }[]) =>
  error === "name-taken"
    ? `You already have a layout called ${list.find((item) => item.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase())?.name ?? name.trim()}.`
    : NAME_ERROR[error];

export const BOTTOM_EMPTY_NOTE = "Nothing is on the bottom strip yet. Move a panel there from its grip.";

/**
 * Home's workspace controls in the top bar: the bottom strip's toggle (Ctrl+J), and the
 * Layout menu with Home's default and saved layouts, saving and managing them, Reset,
 * Fit or Fill, and adding back a closed panel.
 */
export function HomeLayoutMenu() {
  const { layout, change, say } = useHomeLayout();
  const saved = useSavedLayouts();
  const [naming, setNaming] = useState(false);
  const [managing, setManaging] = useState(false);
  const current = layoutName(saved.list, layout, DEFAULT_HOME_LAYOUT);
  const label = current.kind === "default" ? "Default" : current.kind === "saved" ? current.name : "Custom";
  const bottomShows = layout.bottom !== null && !layout.bottomHidden;
  const closed = closedPanels(layout, HOME_PANELS);

  return (
    <>
      <DropdownMenu
        renderTrigger={(props) => (
          <button {...props} type="button" className="home-bar-nav home-layout-btn" aria-label={`Layout: ${label}`} title={`Layout: ${label}`}>
            <PanelsLeftBottom size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        )}
        alignment="end"
        presentation="popover"
      >
        <DropdownMenuRadioGroup
          label="Layouts for Home"
          value={current.kind === "default" ? "default" : current.kind === "saved" ? current.id : ""}
          onChange={(value) => {
            if (value === "default") change(() => DEFAULT_HOME_LAYOUT, "Layout: Default");
            const found = saved.list.find((item) => item.id === value);
            if (found) change(() => found.layout, `Layout: ${found.name}`);
          }}
        >
          <DropdownMenuRadioItem value="default" label="Default" />
          {saved.list.map((item) => (
            <DropdownMenuRadioItem key={item.id} value={item.id} label={item.name} />
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuDivider />
        <DropdownMenuItem label="Save this layout as…" onClick={() => setNaming(true)} />
        {saved.list.length > 0 ? <DropdownMenuItem label="Manage saved layouts…" onClick={() => setManaging(true)} /> : null}
        {sameLayout(layout, DEFAULT_HOME_LAYOUT) ? null : (
          <DropdownMenuItem label="Reset Home to its default" onClick={() => change(() => DEFAULT_HOME_LAYOUT, "Layout: Default")} />
        )}
        <DropdownMenuDivider />
        {layout.fill ? (
          <DropdownMenuItem label="Fit panels to their content" onClick={() => change((now) => setFill(now, false), "Panels fit their content")} />
        ) : (
          <DropdownMenuItem label="Fill each column" onClick={() => change((now) => setFill(now, true), "Panels fill each column")} />
        )}
        <DropdownMenuDivider />
        <DropdownMenuGroup title="Add a panel">
          {closed.length === 0 ? <DropdownMenuItem label="Every panel is open" isDisabled /> : null}
          {closed.map((id) => (
            <DropdownMenuItem
              key={id}
              label={`Add ${HOME_PANEL_NAMES[id]}`}
              onClick={() => change((now) => showPanel(now, id, DEFAULT_HOME_LAYOUT, newGroupId), `Added ${HOME_PANEL_NAMES[id]}`)}
            />
          ))}
        </DropdownMenuGroup>
      </DropdownMenu>
      <button
        type="button"
        className="home-bar-nav home-bar-bottom"
        aria-label={bottomShows ? "Hide the bottom strip" : "Show the bottom strip"}
        aria-pressed={bottomShows}
        title="Bottom strip (Ctrl+J)"
        onClick={() => {
          if (!layout.bottom) say(BOTTOM_EMPTY_NOTE);
          else change((now) => toggleBottom(now), bottomShows ? "Hid the bottom strip" : "Showed the bottom strip");
        }}
      >
        <PanelBottom size={16} strokeWidth={1.5} aria-hidden="true" />
      </button>
      {naming ? (
        <NameDialog
          onClose={() => setNaming(false)}
          onSave={async (name) => {
            const result = await saved.save(name, layout);
            if (!result.ok) return errorText(result.error, name, saved.list);
            setNaming(false);
            say(result.stored === false ? `Saved ${name.trim()} ${UNKEPT}` : `Saved ${name.trim()}`);
            return null;
          }}
        />
      ) : null}
      {managing ? <ManageDialog onClose={() => setManaging(false)} /> : null}
    </>
  );
}

/** Said after an edit this browser wouldn't keep: it lasts only while Home is open. */
const UNKEPT = "only while Home is open: this browser couldn't keep it";

/** Asks for a new layout's name. `onSave` gives why the name won't do, or null once saved. */
function NameDialog({ onClose, onSave }: { onClose: () => void; onSave: (name: string) => Promise<string | null> }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = async () => setError(await onSave(name));
  // The dialog puts focus on its title when it opens; the name is what there is to do, so it starts there.
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => field.current?.querySelector("input")?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <Dialog
      isOpen
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      width={420}
      purpose="form"
    >
      <Layout
        padding={4}
        header={<DialogHeader title="Save this layout" onOpenChange={onClose} hasDivider={false} />}
        content={
          <LayoutContent label="Save this layout">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                save();
              }}
            >
              <VStack gap={3}>
                {error ? <Banner status="error" title={error} container="section" collapsible={false} role="alert" /> : null}
                <div ref={field}>
                  <TextInput label="Name" placeholder="e.g. Planning, Catching up" value={name} onChange={setName} />
                </div>
              </VStack>
            </form>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} vAlign="center">
              <Button label="Cancel" variant="secondary" onClick={onClose} />
              <Button label="Save" variant="primary" onClick={save} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

/** Every saved layout: rename it, replace what it holds with the layout on screen, or remove it. */
function ManageDialog({ onClose }: { onClose: () => void }) {
  const { layout, say } = useHomeLayout();
  const saved = useSavedLayouts();
  const [names, setNames] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);

  async function rename(id: string, was: string) {
    const name = names[id] ?? was;
    const result = await saved.rename(id, name);
    if (!result.ok) {
      setErrors((now) => ({ ...now, [id]: errorText(result.error, name, saved.list) }));
      return;
    }
    setErrors((now) => ({ ...now, [id]: "" }));
    setNames((now) => {
      const next = { ...now };
      delete next[id];
      return next;
    });
    say(result.stored === false ? `Renamed ${was} to ${name.trim()} ${UNKEPT}` : `Renamed ${was} to ${name.trim()}`);
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      width={520}
      purpose="form"
    >
      <Layout
        padding={4}
        header={<DialogHeader title="Saved layouts" onOpenChange={onClose} hasDivider={false} />}
        content={
          <LayoutContent label="Saved layouts">
            <VStack gap={3}>
              {saved.list.length === 0 ? <p className="home-layouts-none">No saved layouts. Save one from the Layout menu.</p> : null}
              {saved.list.map((item) => {
                const value = names[item.id] ?? item.name;
                return (
                  <div key={item.id} className="home-layouts-row">
                    <form
                      className="home-layouts-name"
                      onSubmit={(event) => {
                        event.preventDefault();
                        rename(item.id, item.name);
                      }}
                    >
                      <TextInput
                        label={`Name of ${item.name}`}
                        isLabelHidden
                        value={value}
                        onChange={(next) => setNames((now) => ({ ...now, [item.id]: next }))}
                      />
                      <Button
                        label="Rename"
                        aria-label={`Rename ${item.name}`}
                        size="sm"
                        variant="secondary"
                        isDisabled={value.trim() === item.name}
                        onClick={() => rename(item.id, item.name)}
                      />
                    </form>
                    {errors[item.id] ? <p className="home-layouts-error" role="alert">{errors[item.id]}</p> : null}
                    <HStack gap={2} vAlign="center">
                      <Button
                        label="Replace with this layout"
                        aria-label={`Replace ${item.name} with this layout`}
                        size="sm"
                        variant="ghost"
                        isDisabled={sameLayout(item.layout, layout)}
                        onClick={async () => {
                          const result = await saved.replace(item.id, layout);
                          if (result.ok) say(result.stored === false ? `${item.name} holds this layout ${UNKEPT}` : `${item.name} now holds this layout`);
                        }}
                      />
                      <Button
                        label="Remove"
                        aria-label={`Remove ${item.name}`}
                        size="sm"
                        variant="ghost"
                        onClick={() => setRemoving({ id: item.id, name: item.name })}
                      />
                    </HStack>
                  </div>
                );
              })}
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} vAlign="center">
              <Button label="Done" variant="secondary" onClick={onClose} />
            </HStack>
          </LayoutFooter>
        }
      />
      <AlertDialog
        isOpen={removing !== null}
        onOpenChange={(next) => {
          if (!next) setRemoving(null);
        }}
        title={removing ? `Remove ${removing.name}?` : ""}
        description="Home keeps the layout on screen. Only the saved one goes."
        actionLabel="Remove"
        onAction={() => {
          if (removing) {
            const { id, name } = removing;
            void saved.remove(id).then((result) =>
              say(result.ok && result.stored === false ? `Removed ${name} only while Home is open: this browser couldn't forget it, so it may come back` : `Removed ${name}`),
            );
          }
          setRemoving(null);
        }}
      />
    </Dialog>
  );
}
