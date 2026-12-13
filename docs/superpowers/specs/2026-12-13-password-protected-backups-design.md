# Password-protected backups

## Why
A backup is the whole career: contacts and their messages, documents, resumes,
assistant chats. People export it to move it somewhere else (another computer, a
USB stick, an email), and a plain zip is readable by anyone who gets it. A
password lets the file travel without being readable, and catches tampering.

## Decided
- Optional. Export opens a "Back up Docier" window with "Protect with a password",
  on by default. Off gives today's plain zip.
- Password typed twice, at least 8 characters, with the warning that Docier can't
  recover it and the backup can't be opened without it.
- The whole archive is encrypted: scrypt turns the password into a key, AES-256-GCM
  locks the zip. GCM refuses a wrong password and a changed file alike, before
  anything is written. Built into Node; nothing new installed.
- The file still downloads as `docier-backup.zip`. Restore looks at the first bytes:
  a protected backup asks for its password; a plain one restores as before.
- Existing plain backups keep restoring. The password is never stored.
- Wrong password: "That password doesn't open this backup. Nothing was changed."

## Approaches considered
- Encrypt the zip server-side, as above (picked): one place, works for every caller.
- Zip's own password protection: weak (ZipCrypto) or needs a new library, and the
  manifest would stay readable.
- Encrypt in the browser: duplicates the rules, and the server's restore would still
  need to unlock it.

## Left to the builder
File layout of a protected backup (a short header naming the format, scrypt
settings, salt and nonce, then the locked zip), how the password reaches the
server (request body, never the address), and the window's layout.
