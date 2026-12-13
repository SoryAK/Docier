/** What restoring does, said before it happens. Restore joins the backup with what is here. */
export const RESTORE_EFFECTS = [
  "Anything that's also in the backup goes back to the backup's version.",
  "Anything new you've added since the backup stays, like a new job or a new board.",
  "Changes inside something that's also in the backup go back too, like an achievement added to a job the backup already has.",
  "Things you've deleted since the backup can come back.",
  "Gmail and other sign-ins aren't in a backup, so connect those again if you need to. On another computer, enter your AI model keys again too.",
] as const;

const NOT_A_BACKUP = "That file isn't a Docier backup. Choose the .zip or .docier file you got from Back up Docier. Nothing was changed.";
const DAMAGED = "That backup is damaged or was changed after it was exported. Try another copy. Nothing was changed.";
const TOO_LARGE = "That backup is too large to restore. Nothing was changed.";

const PROBLEMS: Record<string, string> = {
  "archive-required": NOT_A_BACKUP,
  "archive-invalid": NOT_A_BACKUP,
  "manifest-invalid": NOT_A_BACKUP,
  "format-unsupported": "That backup came from a different version of Docier. Update Docier, then try again. Nothing was changed.",
  "checksum-mismatch": DAMAGED,
  "file-unlisted": DAMAGED,
  "path-invalid": DAMAGED,
  "archive-too-large": TOO_LARGE,
  "password-required": "This backup is protected. Type its password, then restore.",
  "password-wrong": "That password doesn't open this backup. Nothing was changed.",
  "too-large": TOO_LARGE,
};

/**
 * What to tell the owner when a restore fails. The server refuses a bad backup
 * before it writes anything. Any other failure can't promise that, but the same
 * backup can safely be restored again.
 */
export function restoreProblem(code: unknown): string {
  if (restoreRefused(code)) return PROBLEMS[code as string]!;
  return "The restore didn't finish, and part of it may have been put back. Docier reloads when you close this. Check that Docier is still running, then try the same backup again.";
}

/** The server turned the backup away before writing anything, so what's on screen is still true. */
export function restoreRefused(code: unknown): boolean {
  return typeof code === "string" && Object.hasOwn(PROBLEMS, code);
}
