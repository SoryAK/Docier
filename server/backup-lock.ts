import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { BACKUP_PASSWORD_MIN } from "../core/index";
import { PortabilityError } from "./portability";

// A protected backup: a short header, then the backup zip locked with AES-256-GCM.
// The key comes from the password through scrypt, with the settings and a fresh
// salt kept in the header. The header is checked along with the contents, so a
// wrong password and a changed file are both refused before anything is restored.
//
//   "DOCLOCK1" | log2 N (1) | r (1) | p (1) | salt (16) | nonce (12) | locked zip | tag (16)
const MAGIC = Buffer.from("DOCLOCK1", "ascii");
const LOG_N = 15;
const R = 8;
const P = 1;
const SALT = 16;
const NONCE = 12;
const TAG = 16;
const HEADER = MAGIC.length + 3 + SALT + NONCE;

function keyFor(password: string, salt: Uint8Array, logN: number, r: number, p: number): Buffer {
  const n = 2 ** logN;
  return scryptSync(password.normalize("NFC"), salt, 32, { N: n, r, p, maxmem: 256 * n * r + 1024 * 1024 });
}

/** True when the bytes are a protected backup rather than a plain zip. */
export function isLockedBackup(bytes: Uint8Array): boolean {
  return bytes.byteLength >= MAGIC.length && Buffer.from(bytes.subarray(0, MAGIC.length)).equals(MAGIC);
}

export function lockBackup(zip: Uint8Array, password: string): Uint8Array {
  if (password.length < BACKUP_PASSWORD_MIN) throw new PortabilityError("password-too-short");
  const salt = randomBytes(SALT);
  const nonce = randomBytes(NONCE);
  const header = Buffer.concat([MAGIC, Buffer.from([LOG_N, R, P]), salt, nonce]);
  const cipher = createCipheriv("aes-256-gcm", keyFor(password, salt, LOG_N, R, P), nonce);
  cipher.setAAD(header);
  const locked = Buffer.concat([cipher.update(zip), cipher.final()]);
  return new Uint8Array(Buffer.concat([header, locked, cipher.getAuthTag()]));
}

export function unlockBackup(bytes: Uint8Array, password: string): Uint8Array {
  if (!isLockedBackup(bytes) || bytes.byteLength < HEADER + TAG) throw new PortabilityError("archive-invalid");
  if (!password) throw new PortabilityError("password-required");
  const all = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const [logN, r, p] = [all[MAGIC.length]!, all[MAGIC.length + 1]!, all[MAGIC.length + 2]!];
  // Settings come from the file, so only ones Docier would write are tried:
  // anything heavier could tie the computer up before the password is even checked.
  if (logN < 14 || logN > 17 || r < 1 || r > 8 || p !== 1) throw new PortabilityError("archive-invalid");
  const header = all.subarray(0, HEADER);
  const salt = all.subarray(MAGIC.length + 3, MAGIC.length + 3 + SALT);
  const nonce = all.subarray(MAGIC.length + 3 + SALT, HEADER);
  const decipher = createDecipheriv("aes-256-gcm", keyFor(password, salt, logN, r, p), nonce);
  decipher.setAAD(header);
  decipher.setAuthTag(all.subarray(all.length - TAG));
  try {
    return new Uint8Array(Buffer.concat([decipher.update(all.subarray(HEADER, all.length - TAG)), decipher.final()]));
  } catch {
    // GCM can't tell a wrong password from a changed file; both leave everything as it was.
    throw new PortabilityError("password-wrong");
  }
}

/** The plain zip inside a backup: unlocked when it is protected, as it is otherwise. */
export function openBackup(bytes: Uint8Array, password: string | null): Uint8Array {
  return isLockedBackup(bytes) ? unlockBackup(bytes, password ?? "") : bytes;
}
