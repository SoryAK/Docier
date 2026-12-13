import { describe, expect, it } from "vitest";
import { staticCacheControl } from "./static-cache";

describe("how long the window may keep the app's files", () => {
  it("checks for a new page every time, so an installed update shows on the next open", () => {
    expect(staticCacheControl("web/dist/index.html")).toBe("no-cache");
    expect(staticCacheControl("C:\\Users\\a\\AppData\\Local\\Docier\\resources\\web\\index.html")).toBe("no-cache");
    expect(staticCacheControl("web/dist/favicon.svg")).toBe("no-cache");
  });

  it("keeps built files, whose names change with every build", () => {
    expect(staticCacheControl("web/dist/assets/index-D_13363F.js")).toBe("public, max-age=31536000, immutable");
    expect(staticCacheControl("C:\\Docier\\resources\\web\\assets\\index-D_13363F.css")).toBe(
      "public, max-age=31536000, immutable",
    );
  });
});
