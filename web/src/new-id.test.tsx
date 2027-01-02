import { afterEach, describe, expect, it } from "vitest";
import { prepareClientLocationId } from "@core/work-map";
import { newId } from "./new-id";

const real = Object.getOwnPropertyDescriptor(globalThis.crypto, "randomUUID");
afterEach(() => {
  if (real) Object.defineProperty(globalThis.crypto, "randomUUID", real);
});

describe("A new id made in the browser", () => {
  it("is shaped like a UUID and new each time, with or without randomUUID", () => {
    for (const secure of [true, false]) {
      if (!secure) Object.defineProperty(globalThis.crypto, "randomUUID", { value: undefined, configurable: true });
      const ids = Array.from({ length: 50 }, () => newId());
      expect(new Set(ids).size).toBe(50);
      for (const id of ids) {
        expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        // The server takes it as a place's id.
        expect(prepareClientLocationId(id)).toEqual({ ok: true, value: id });
      }
    }
  });
});
