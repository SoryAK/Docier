import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { vi } from "vitest";

// Every DropdownMenu preloads its touch bottom-sheet list when it first appears,
// whichever presentation it uses. In the test page that load costs seconds on the
// first test of each file. The app's menus open as popovers, so the list is never
// shown: a stand-in keeps the preload quick.
const menus = dirname(createRequire(import.meta.url).resolve("@astryxdesign/core/DropdownMenu"));
vi.doMock(join(menus, "MenuBottomSheetActionList.js"), () => ({ MenuBottomSheetActionList: () => null }));
