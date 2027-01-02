/**
 * The newest backup format. Format 2 is a backup holding a repeat with no end date: a release from
 * before them reads only format 1 and would restore such a repeat as one that has stopped, so it
 * refuses format 2 instead. Format 3 is a backup holding a Schedule event: a release from before
 * events would restore everything else, leave the events out and still say it was restored, so it
 * refuses format 3. Format 4 is a backup holding a pay schedule or a pay change dated by day: a release
 * from before them would restore jobs linked to schedules it left out, and pay it can't save again, so
 * it refuses format 4. Format 5 is a backup holding a payday change: a release from before them would
 * restore the schedules and jobs but leave the changes out, so it refuses format 5. A backup without any of these
 * stays format 1, which every release reads.
 */
export const PORTABLE_FORMAT_VERSION = 5;

/** Every backup format this release restores. */
export const READABLE_PORTABLE_FORMATS: readonly number[] = [1, 2, 3, 4, 5];

/** Whether stored details, or a copy kept for undo, log a pay change by day; changes were logged by month before. */
function logsDayDatedPay(json: unknown): boolean {
  if (typeof json !== "string") return false;
  try {
    const history = (JSON.parse(json) as { payHistory?: unknown }).payHistory;
    return Array.isArray(history) && history.some((event) => typeof event?.date === "string" && event.date.length === 10);
  } catch {
    return false;
  }
}

/** A column of a backup row, or nothing. */
function column(row: unknown, name: string): unknown {
  return row && typeof row === "object" ? (row as Record<string, unknown>)[name] : undefined;
}

/** Whether a role logs a pay change by day, now or in a change undo can bring back. */
function hasDayDatedPay(tables: Record<string, readonly unknown[] | undefined>): boolean {
  if ((tables.work_history_details ?? []).some((row) => logsDayDatedPay(column(row, "details_json")))) return true;
  return (tables.role_edits ?? []).some((row) => logsDayDatedPay(column(row, "before_json")) || logsDayDatedPay(column(row, "after_json")));
}

/** The format a backup of these tables is written in: the oldest one that keeps it whole. */
export function portableFormatFor(tables: Record<string, readonly unknown[] | undefined>): number {
  if ((tables.payday_changes?.length ?? 0) > 0) return 5;
  if ((tables.pay_schedules?.length ?? 0) > 0 || hasDayDatedPay(tables)) return 4;
  if ((tables.schedule_events?.length ?? 0) > 0) return 3;
  return (tables.role_shift_repeats?.length ?? 0) > 0 ? 2 : 1;
}

export type PortableManifest = {
  formatVersion: number;
  product: "Proforna";
  exportedAt: string;
  occupantId: string;
  dataFile: "data.json";
  fileCount: number;
  checksums: Record<string, string>;
};

export type IntegrationKind = "calendar" | "email" | "job-board";

export type IntegrationConnection = {
  id: string;
  occupantId: string;
  kind: IntegrationKind;
  label: string;
  config: Record<string, unknown>;
  status: "configured" | "disabled";
  createdAt: string;
};

export function validatePortableManifest(
  value: unknown,
):
  | { ok: true; value: PortableManifest }
  | { ok: false; error: "manifest-invalid" | "format-unsupported" } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "manifest-invalid" };
  }
  const manifest = value as Partial<PortableManifest>;
  if (
    manifest.product !== "Proforna" ||
    typeof manifest.exportedAt !== "string" ||
    typeof manifest.occupantId !== "string" ||
    manifest.dataFile !== "data.json" ||
    typeof manifest.fileCount !== "number" ||
    !manifest.checksums ||
    typeof manifest.checksums !== "object"
  ) {
    return { ok: false, error: "manifest-invalid" };
  }
  if (typeof manifest.formatVersion !== "number" || !READABLE_PORTABLE_FORMATS.includes(manifest.formatVersion)) {
    return { ok: false, error: "format-unsupported" };
  }
  return { ok: true, value: manifest as PortableManifest };
}

export const CURATED_CAPABILITIES = {
  promoted: [
    "document-vault",
    "portable-export-restore",
    "calendar-adapter",
    "email-adapter",
    "job-board-adapter",
    "career-and-learning-plans",
  ],
  deferred: [
    "inventory-crm",
    "document-rag",
    "interview-rooms",
    "immersive-work-map",
  ],
} as const;

export type IntegrationError = "kind-invalid" | "label-required" | "secret-not-allowed";

/**
 * The one reading of an integration submission, shared by adding and changing
 * one. Adapter settings hold only metadata; secrets belong in the vault.
 */
export function prepareIntegration(
  input: unknown,
):
  | { ok: true; value: Pick<IntegrationConnection, "kind" | "label" | "config"> }
  | { ok: false; error: IntegrationError } {
  const record =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  const kind = record.kind;
  if (kind !== "calendar" && kind !== "email" && kind !== "job-board") {
    return { ok: false, error: "kind-invalid" };
  }
  const label = typeof record.label === "string" ? record.label.trim() : "";
  if (!label) return { ok: false, error: "label-required" };
  const config =
    record.config && typeof record.config === "object" && !Array.isArray(record.config)
      ? (record.config as Record<string, unknown>)
      : {};
  if (holdsSecret(config)) return { ok: false, error: "secret-not-allowed" };
  return { ok: true, value: { kind, label, config } };
}

const SECRET_KEY = /password|secret|api.?key|access.?token|refresh.?token/i;

/** True when any key, at any depth of objects and arrays, names a secret. */
function holdsSecret(value: unknown, depth = 0): boolean {
  // Settings are shallow metadata; anything nested this deep is refused outright.
  if (depth > 20) return true;
  if (Array.isArray(value)) return value.some((item) => holdsSecret(item, depth + 1));
  if (!value || typeof value !== "object") return false;
  return Object.entries(value as Record<string, unknown>).some(
    ([key, item]) => SECRET_KEY.test(key) || holdsSecret(item, depth + 1),
  );
}
