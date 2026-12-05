import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FRAMING } from "@core/personal-tools";
import { photoData, photoPiece } from "./photo-data";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { fakeCanvas } from "./test/canvas";

const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
});
afterEach(() => server.close());

async function toolPhotoUrl(): Promise<string> {
  const tool = (await (
    await fetch("/api/tools", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Ladder" }) })
  ).json()) as { tool: { id: string } };
  const form = new FormData();
  form.append("photos", new File([PNG], "ladder.png", { type: "image/png" }));
  const added = (await (await fetch(`/api/tools/${tool.tool.id}/photos`, { method: "POST", body: form })).json()) as {
    tool: { photos: Array<{ url: string }> };
  };
  return added.tool.photos[0]!.url;
}

describe("preparing a photo", () => {
  it("keeps a tall photo within the height limit too", async () => {
    const canvas = fakeCanvas({ width: 600, height: 4000 });
    try {
      expect(await photoData(await toolPhotoUrl(), DEFAULT_FRAMING)).toMatch(/^data:image\/jpeg/);
      expect(canvas.sizes[0]).toEqual({ width: 144, height: 960 });
    } finally {
      canvas.restore();
    }
  });

  it("shrinks a wide photo to 640 across", async () => {
    const canvas = fakeCanvas({ width: 3200, height: 1600 });
    try {
      await photoData(await toolPhotoUrl(), DEFAULT_FRAMING);
      expect(canvas.sizes[0]).toEqual({ width: 640, height: 320 });
    } finally {
      canvas.restore();
    }
  });
});

describe("a photo's focal point", () => {
  it("stays where it was saved when nothing is cut away", async () => {
    const canvas = fakeCanvas({ width: 1200, height: 800 });
    try {
      const piece = await photoPiece(await toolPhotoUrl(), { ...DEFAULT_FRAMING, focusX: 20, focusY: 80 });
      expect(piece).toMatchObject({ focusX: 20, focusY: 80 });
    } finally {
      canvas.restore();
    }
  });

  it("moves with the cut when zoomed in near an edge", async () => {
    const canvas = fakeCanvas({ width: 1200, height: 800 });
    try {
      // Zoomed in twice: 600 across is kept, and it can't start left of 0, so 120 across lands at 20%.
      const piece = await photoPiece(await toolPhotoUrl(), { ...DEFAULT_FRAMING, zoom: 2, focusX: 10, focusY: 50 });
      expect(piece).toMatchObject({ focusX: 20, focusY: 50 });
    } finally {
      canvas.restore();
    }
  });
});

describe("a photo that takes too long", () => {
  it("is left out once its time is up, even while it is still being read", async () => {
    const url = await toolPhotoUrl();
    const real = globalThis.createImageBitmap;
    let started = () => {};
    const reading = new Promise<void>((resolve) => (started = resolve));
    globalThis.createImageBitmap = (() => {
      started();
      return new Promise(() => {});
    }) as never;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const result = photoData(url, DEFAULT_FRAMING);
      await reading;
      vi.advanceTimersByTime(15000);
      expect(await result).toBeNull();
    } finally {
      vi.useRealTimers();
      globalThis.createImageBitmap = real;
    }
  });
});
