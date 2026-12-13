import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Memory: whatever a screen starts, it also stops. A file that opens one of
 * these without the matching close keeps memory, listeners or timers alive
 * after the screen is gone. See docs/audit.md, "Memory and speed".
 */
const PAIRS: Array<{ opens: RegExp; closes: RegExp; name: string }> = [
  { name: "photo URL", opens: /URL\.createObjectURL\(/, closes: /URL\.revokeObjectURL\(/ },
  { name: "event listener", opens: /\.addEventListener\(/, closes: /\.removeEventListener\(/ },
  { name: "interval", opens: /\bsetInterval\(/, closes: /\bclearInterval\(/ },
  { name: "broadcast channel", opens: /new BroadcastChannel\(/, closes: /\.close\(\)/ },
  { name: "observer", opens: /new (Resize|Intersection|Mutation)Observer\(/, closes: /\.disconnect\(\)/ },
];

/**
 * Files allowed to open without closing, each with its reason. Listeners on
 * an element that is removed with it need no removal.
 */
const ALLOWED: Record<string, string[]> = {
  "web/src/GoogleWorkMap.tsx": ["event listener"],
};

const root = join(import.meta.dirname, "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name))
    // Forward slashes on every system, so the paths match ALLOWED.
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .filter((path) => !path.startsWith("web/src/test/") && !path.includes("prototype"));
}

describe("web cleanup", () => {
  it("closes what each screen opens", () => {
    const missing: string[] = [];
    for (const path of sourceFiles(join(root, "web/src"))) {
      const text = readFileSync(join(root, path), "utf8");
      for (const pair of PAIRS) {
        if (pair.opens.test(text) && !pair.closes.test(text) && !ALLOWED[path]?.includes(pair.name)) {
          missing.push(`${path}: ${pair.name} opened but never closed`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
