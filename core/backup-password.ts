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
