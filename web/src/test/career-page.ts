/** Sets up a career page through the real API, for preview tests. */
export const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);

export const send = (method: string, path: string, body?: unknown) =>
  fetch(path, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** A tool on the career page with one photo. Returns its id. */
export async function toolWithPhoto(name: string, fields: Record<string, unknown> = {}): Promise<string> {
  const tool = (await (await send("POST", "/api/tools", { name, onCareerPage: true, ...fields })).json()) as { tool: { id: string } };
  const form = new FormData();
  form.append("photos", new File([PNG], `${name}.png`, { type: "image/png" }));
  await fetch(`/api/tools/${tool.tool.id}/photos`, { method: "POST", body: form });
  return tool.tool.id;
}

/** Saves the page's address and sections. */
export const pageSettings = (sections: string[]) =>
  send("PUT", "/api/work-map/settings", { slug: "jordan", visibility: "unlisted", sections });
