/** Shortest password a protected backup accepts. */
export const BACKUP_PASSWORD_MIN = 8;

/**
 * What's wrong with a password chosen for a backup, or null when it can be used.
 * Docier can't recover it, so it is typed twice.
 */
export function backupPasswordProblem(password: string, again: string): string | null {
  if (password.length < BACKUP_PASSWORD_MIN) return `Use at least ${BACKUP_PASSWORD_MIN} characters.`;
  if (password !== again) return "The two passwords don't match.";
  return null;
}

/** A plain backup is an ordinary zip. */
export const PLAIN_BACKUP_NAME = "docier-backup.zip";
/** A protected backup can't be opened as a zip, so it gets Docier's own ending. */
export const PROTECTED_BACKUP_NAME = "docier-backup.docier";
/** What the restore window's file picker takes: both kinds. */
export const BACKUP_FILE_TYPES = ".zip,application/zip,.docier";
