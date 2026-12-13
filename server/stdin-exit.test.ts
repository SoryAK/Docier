import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { exitWhenStdinCloses } from "./stdin-exit";

describe("exitWhenStdinCloses", () => {
  it("does nothing when the desktop app did not ask for it", () => {
    const stdin = new PassThrough();
    const exit = vi.fn();
    expect(exitWhenStdinCloses(stdin, {}, exit)).toBe(false);
    stdin.end();
    stdin.resume();
    return new Promise<void>((resolve) =>
      setImmediate(() => {
        expect(exit).not.toHaveBeenCalled();
        resolve();
      }),
    );
  });

  it("exits once when the desktop app closes the pipe", async () => {
    const stdin = new PassThrough();
    const exit = vi.fn();
    expect(exitWhenStdinCloses(stdin, { DOCIER_EXIT_ON_STDIN_CLOSE: "1" }, exit)).toBe(true);
    stdin.write("ignored");
    expect(exit).not.toHaveBeenCalled();
    stdin.end();
    stdin.destroy();
    await new Promise((resolve) => setImmediate(resolve));
    expect(exit).toHaveBeenCalledTimes(1);
  });
});
