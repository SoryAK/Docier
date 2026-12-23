import { useEffect, useMemo, useState } from "react";
import { CommandPalette } from "@astryxdesign/core/CommandPalette";
import type { SearchableItem, SearchSource } from "@astryxdesign/core/Typeahead";
import { formatHistoryPlace, type CareerHistorySectionKey } from "@core/career-history";
import type { WorkMapRole } from "@core/work-map";
import { roleSearchEntries, type RoleSearchTarget } from "@core/role-search";
import { EQUIPMENT_CATEGORY_LABEL } from "@core/role-gear";
import { TOOL_OWNERSHIP_LABEL, toolSearchText, type PersonalTool } from "@core/personal-tools";
import { liveUpdates } from "./HomeCenter";

const PLACES = [
  { id: "profile", label: "Profile", detail: "Name and links" },
  { id: "history", label: "Career history", detail: "Roles on this board" },
  { id: "map", label: "Map", detail: "Places for the roles" },
  { id: "updates", label: "Updates", detail: "Notes from current roles" },
  { id: "media", label: "Media and events", detail: "Photos and events" },
  { id: "proforna", label: "Chat", detail: "Ask about your career" },
] as const;

export type SearchPlace = (typeof PLACES)[number]["id"];

/** Adding a role from search does what the Add menu in the bar does. */
const ADDS: Array<{ kind: CareerHistorySectionKey; label: string }> = [
  { kind: "job", label: "Add a job" },
  { kind: "internship", label: "Add an internship" },
  { kind: "school", label: "Add a school" },
];

type PaletteHit = SearchableItem<{
  group: string;
  detail: string;
  haystack: string;
}>;

export function HomeSearch({
  open,
  onOpenChange,
  onPlace,
  onRole,
  onUpdate,
  onTool,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPlace: (id: SearchPlace) => void;
  /** Opens a role, at the thing that was found in it when there is one. */
  onRole: (id: string, target?: RoleSearchTarget) => void;
  onUpdate: (id: string, roleId: string) => void;
  /** Opens a tool in My Tools. */
  onTool: (id: string) => void;
  /** Starts adding a job, internship or school. */
  onAdd: (kind: CareerHistorySectionKey) => void;
}) {
  const [roles, setRoles] = useState<WorkMapRole[]>([]);
  const [tools, setTools] = useState<PersonalTool[]>([]);

  useEffect(() => {
    if (!open) return;
    // Answers to an earlier opening are ignored, so a late one can't bring back a deleted tool or role.
    let ignore = false;
    void fetch("/api/work-map")
      .then(async (response) => {
        if (!response.ok) return;
        const body = (await response.json()) as { roles?: WorkMapRole[] };
        if (!ignore) setRoles(body.roles ?? []);
      })
      .catch(() => {
        if (!ignore) setRoles([]);
      });
    void fetch("/api/tools")
      .then(async (response) => {
        if (!response.ok) return;
        const body = (await response.json()) as { tools?: PersonalTool[] };
        if (!ignore) setTools(body.tools ?? []);
      })
      .catch(() => {
        if (!ignore) setTools([]);
      });
    return () => {
      ignore = true;
    };
  }, [open]);

  const palette = useMemo(() => buildPalette(roles, tools), [roles, tools]);
  const targets = useMemo(
    () => new Map(roles.flatMap((role) => roleSearchEntries(role)).map((entry) => [entry.id, entry])),
    [roles],
  );

  function pick(value: string) {
    const split = value.indexOf(":");
    const kind = split === -1 ? "" : value.slice(0, split);
    const target = split === -1 ? value : value.slice(split + 1);
    if (kind === "place" && PLACES.some((item) => item.id === target)) {
      onPlace(target as SearchPlace);
      return;
    }
    if (kind === "add") {
      const add = ADDS.find((item) => item.kind === target);
      if (add) {
        onOpenChange(false);
        onAdd(add.kind);
      }
      return;
    }
    if (kind === "role") onRole(target);
    if (kind === "tool") onTool(target);
    if (kind === "inside") {
      const entry = targets.get(target);
      if (entry) onRole(entry.roleId, entry.target);
    }
    if (kind === "update") {
      const cut = target.indexOf(":");
      if (cut === -1) return;
      onUpdate(target.slice(cut + 1), target.slice(0, cut));
    }
  }

  return (
    <CommandPalette
      isOpen={open}
      onOpenChange={onOpenChange}
      searchSource={palette}
      label="Search"
      emptySearchText="Nothing matches that."
      onValueChange={pick}
      renderItem={(item) => (
        <span className="home-palette-hit">
          <strong>{item.label}</strong>
          {item.auxiliaryData?.detail ? <span>{item.auxiliaryData.detail}</span> : null}
        </span>
      )}
    />
  );
}

function buildPalette(roles: WorkMapRole[], tools: PersonalTool[]): SearchSource<PaletteHit> {
  const places: PaletteHit[] = PLACES.map((item) => ({
    id: `place:${item.id}`,
    label: item.label,
    auxiliaryData: {
      group: "Places",
      detail: item.detail,
      haystack: `${item.label} ${item.detail}`,
    },
  }));
  const roleHits: PaletteHit[] = roles.map((role) => {
    const label = role.organization || role.title || "Untitled";
    const detail = [role.title, formatHistoryPlace(role)].filter(Boolean).join(" · ");
    return {
      id: `role:${role.id}`,
      label,
      auxiliaryData: {
        group: "Roles",
        detail,
        haystack: [label, detail, role.details.summary, role.description, ...role.details.skills, ...role.details.skillsGained].join(" "),
      },
    };
  });
  const updateHits: PaletteHit[] = roles.flatMap((role) =>
    // Achievements have a group of their own, so Updates leaves them out.
    liveUpdates([role]).filter((item) => item.kind !== "Achievement").map((item) => ({
      id: `update:${role.id}:${item.id}`,
      label: item.organization,
      auxiliaryData: {
        group: "Updates",
        detail: `${item.kind} · ${item.text}`,
        haystack: `${item.organization} ${item.kind} ${item.text}`,
      },
    })),
  );
  const insideHits: PaletteHit[] = roles.flatMap((role) =>
    roleSearchEntries(role).map((entry) => ({
      id: `inside:${entry.id}`,
      label: entry.label,
      auxiliaryData: { group: entry.group, detail: entry.detail, haystack: `${entry.label} ${entry.detail}` },
    })),
  );
  const toolHits: PaletteHit[] = tools.map((tool) => ({
    id: `tool:${tool.id}`,
    label: tool.name,
    auxiliaryData: {
      group: "Tools",
      detail: `${TOOL_OWNERSHIP_LABEL[tool.ownership]} · ${EQUIPMENT_CATEGORY_LABEL[tool.category]}`,
      haystack: toolSearchText(tool),
    },
  }));
  const adds: PaletteHit[] = ADDS.map((item) => ({
    id: `add:${item.kind}`,
    label: item.label,
    auxiliaryData: { group: "Add", detail: "Opens its form in Career history", haystack: `${item.label} new ${item.kind}` },
  }));
  const all = [...places, ...adds, ...roleHits, ...insideHits, ...toolHits, ...updateHits];
  return {
    bootstrap: () => [...places, ...adds],
    search: (query) => {
      const needle = query.trim().toLowerCase();
      if (!needle) return [...places, ...adds];
      return all.filter((item) => (item.auxiliaryData?.haystack ?? item.label).toLowerCase().includes(needle));
    },
  };
}
