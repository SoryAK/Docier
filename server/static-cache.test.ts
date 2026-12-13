import { describe, expect, it } from "vitest";
import { staticCacheControl } from "./static-cache";

const KEEP = "public, max-age=31536000, immutable";

describe("how long the window may keep the app's files", () => {
  it("checks for a new page every time, so an installed update shows on the next open", () => {
    expect(staticCacheControl("web/dist/index.html", "web/dist")).toBe("no-cache");
    expect(
      staticCacheControl("C:\\Users\\a\\AppData\\Local\\Docier\\resources\\web\\index.html", "C:\\Users\\a\\AppData\\Local\\Docier\\resources\\web"),
    ).toBe("no-cache");
    expect(staticCacheControl("web/dist/favicon.svg", "web/dist")).toBe("no-cache");
  });

  it("keeps built files, whose names change with every build", () => {
    expect(staticCacheControl("web/dist/assets/index-D_13363F.js", "web/dist")).toBe(KEEP);
    expect(staticCacheControl("C:\\Docier\\resources\\web\\assets\\index-D_13363F.css", "C:\\Docier\\resources\\web")).toBe(KEEP);
  });

  it("looks only inside the app's own folder, whatever the folders above it are called", () => {
    expect(staticCacheControl("/tmp/assets/docier/web/index.html", "/tmp/assets/docier/web")).toBe("no-cache");
    expect(staticCacheControl("/tmp/assets/docier/web/assets/app-1.js", "/tmp/assets/docier/web")).toBe(KEEP);
  });
});
