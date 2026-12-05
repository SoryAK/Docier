import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CareerPreviewProvider, useCareerPreview } from "./CareerPreviewData";
import { pageSettings, send, toolWithPhoto } from "./test/career-page";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { fakeCanvas } from "./test/canvas";

const JPEG = "data:image/jpeg;base64,/9j/U0hSVU5L";

let server: ReturnType<typeof useRealApp>;
let canvas: ReturnType<typeof fakeCanvas>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
  canvas = fakeCanvas();
});
afterEach(() => {
  cleanup();
  canvas.restore();
  server.close();
});

function Show() {
  const preview = useCareerPreview();
  if (!preview) return <p>Not previewing</p>;
  return (
    <div>
      <p>Error: {preview.error}</p>
      <p>Left out: {preview.leftOut}</p>
      <p>Tool photo: {preview.snapshot?.tools?.[0]?.photoUrl ?? ""}</p>
    </div>
  );
}

const fetchedPreview = () => server.requests.some((request) => request.path === "/api/work-map/preview");

describe("the preview's copy of the career page", () => {
  it("reads nothing while not previewing", async () => {
    render(
      <CareerPreviewProvider active={false} revision={0}>
        <Show />
      </CareerPreviewProvider>,
    );
    expect(screen.getByText("Not previewing")).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchedPreview()).toBe(false);
  });

  it("previews prepared photos, as they'll publish", async () => {
    await send("PUT", "/api/profile", { fullName: "Jordan Avery" });
    await toolWithPhoto("Drill");
    await pageSettings(["profile", "tools"]);
    render(
      <CareerPreviewProvider active revision={0}>
        <Show />
      </CareerPreviewProvider>,
    );
    expect(await screen.findByText(`Tool photo: ${JPEG}`)).toBeTruthy();
    expect(screen.getByText("Left out:").textContent).toBe("Left out: ");
  });

  it("says which photos would be left off", async () => {
    await toolWithPhoto("Drill");
    await pageSettings(["profile", "tools"]);
    globalThis.createImageBitmap = (async () => {
      throw new Error("unreadable");
    }) as never;
    render(
      <CareerPreviewProvider active revision={0}>
        <Show />
      </CareerPreviewProvider>,
    );
    expect(await screen.findByText("Left out: 1 photo couldn't be added: Drill.")).toBeTruthy();
  });

  it("says when the preview can't be built", async () => {
    server.failWhen((method, path) => method === "GET" && path === "/api/work-map/preview");
    render(
      <CareerPreviewProvider active revision={0}>
        <Show />
      </CareerPreviewProvider>,
    );
    await waitFor(() => expect(screen.getByText(/^Error:/).textContent).toBe("Error: Could not build the preview."));
  });
});
