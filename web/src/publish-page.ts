import { preparePublicPhotos } from "./photo-data";

/**
 * Publishes the career page as the vault has it now. The photos going out are
 * read from the preview, framed, shrunk and re-encoded here first, then sent
 * with the request; one that can't be prepared is left off the page.
 * Stories still needing their check stop it with a 409 `stories-unchecked`;
 * `skipUnchecked` publishes without them. Returns the server's answer (the preview's, when the page can't be made).
 */
export async function publishCareerPage(options: { skipUnchecked?: boolean } = {}): Promise<Response> {
  const preview = await fetch("/api/work-map/preview");
  if (!preview.ok) return preview;
  const { snapshot } = (await preview.json()) as { snapshot: Parameters<typeof preparePublicPhotos>[0] };
  const photos = await preparePublicPhotos(snapshot);
  return fetch("/api/work-map/publish", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(options.skipUnchecked ? { photos, skipUnchecked: true } : { photos }),
  });
}
