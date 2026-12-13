import { relative, resolve } from "node:path";

/**
 * The Cache-Control header for one of the app's own files. The page itself is
 * checked every time, so a new version shows as soon as it is installed;
 * built files in the build's own assets/ folder carry a hash in their names and
 * can be kept. Only the path inside `root` counts, so a folder called assets
 * above the app's own folder changes nothing.
 */
export function staticCacheControl(path: string, root: string): string {
  const slashes = (value: string) => value.replace(/\\/g, "/");
  const inside = slashes(relative(resolve(slashes(root)), resolve(slashes(path))));
  return inside.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache";
}
