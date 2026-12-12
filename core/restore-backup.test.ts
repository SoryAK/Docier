import { describe, expect, it } from "vitest";
import { restoreProblem } from "./restore-backup";

describe("what a failed restore says", () => {
  it("promises nothing changed only when the server refused the backup", () => {
    for (const code of ["archive-invalid", "manifest-invalid", "format-unsupported", "checksum-mismatch", "too-large"]) {
      expect(restoreProblem(code)).toContain("Nothing was changed.");
    }
    for (const code of [undefined, null, 500, "toString", "surprise"]) {
      expect(restoreProblem(code)).not.toContain("Nothing was changed.");
      expect(restoreProblem(code)).toContain("try the same backup again");
    }
  });
});
