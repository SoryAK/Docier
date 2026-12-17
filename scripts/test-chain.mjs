// Runs the whole test suite in pieces, one after another, so a busy machine
// doesn't run every file at once and time tests out.
//
//   pnpm test:chain             four pieces
//   pnpm test:chain 6           six pieces
//   pnpm test:chain 4 web/src   anything after the count goes to each piece
//
// Every piece runs even when one before it fails; the summary at the end says which failed.
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const count = /^\d+$/.test(args[0] ?? "") ? Number(args.shift()) : 4;
if (count < 1) {
  console.error("Give a number of pieces, 1 or more.");
  process.exit(2);
}

const failed = [];
for (let piece = 1; piece <= count; piece += 1) {
  console.log(`\n── Piece ${piece} of ${count} ──`);
  const run = spawnSync("pnpm", ["exec", "vitest", "run", `--shard=${piece}/${count}`, ...args], {
    stdio: "inherit",
    // pnpm is a .cmd file on Windows, which only starts through a shell.
    shell: process.platform === "win32",
  });
  if (run.status !== 0) failed.push(piece);
}

console.log(
  failed.length === 0
    ? `\nAll ${count} pieces passed.`
    : `\n${failed.length === 1 ? "Piece" : "Pieces"} ${failed.join(", ")} of ${count} failed. Scroll up to see which tests.`,
);
process.exit(failed.length === 0 ? 0 : 1);
