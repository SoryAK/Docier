/**
 * The Cache-Control header for one of the app's own files. The page itself is
 * checked every time, so a new version shows as soon as it is installed;
 * built files under assets/ carry a hash in their names and can be kept.
 */
export function staticCacheControl(path: string): string {
  return /[\\/]assets[\\/]/.test(path) ? "public, max-age=31536000, immutable" : "no-cache";
}
