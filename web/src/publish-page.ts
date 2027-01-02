import { preparePublicPhotos } from "./photo-data";

/**
 * Publishes the career page as the vault has it now. The photos going out are
 * read from the preview, framed, shrunk and re-encoded here first, then sent
 * with the request; one that can't be prepared is left off the page.
 * Returns the server's answer (the preview's, when the page can't be made).
 */
export async function publishCareerPage(): Promise<Response> {
  const preview = await fetch("/api/work-map/preview");
  if (!preview.ok) return preview;
  const { snapshot } = (await preview.json()) as { snapshot: Parameters<typeof preparePublicPhotos>[0] };
  const photos = await preparePublicPhotos(snapshot);
  return fetch("/api/work-map/publish", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ photos }),
  });
}

/** What a refused publish says to the occupant, in words rather than its code. */
export function publishFailure(code: string | undefined) {
  if (code === "projection-stale") {
    return "Your page wasn't published because something changed while publishing. Publish again to send the latest version.";
  }
  if (code === "slug-required") {
    return "Save a page address in Publication settings before publishing.";
  }
  if (code === "sections-required") {
    return "Choose at least one section in publication settings before publishing.";
  }
  if (code === "private-not-publishable") {
    return "A private Work Map cannot be published.";
  }
  if (code === "photos-too-large" || code === "too-large") {
    return "Too many photos to publish at once. Make some role photos private, or take some tools off your career page.";
  }
  if (code === "photos-invalid") {
    return "The photos couldn't be prepared. Try publishing again.";
  }
  return code ?? "The Work Map could not be published.";
}
