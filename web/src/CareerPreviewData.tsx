import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { embedPublicPhotos, photosLeftOutNote } from "@core/career-page";
import type { PreviewSnapshot } from "@core/career-preview";
import type { MapSettings } from "@core/map-settings";
import { recruiterWorkMapSnapshot } from "@core/work-map";
import { preparePublicPhotos } from "./photo-data";
import { PREVIEW_REFRESH } from "./preview-placement";
import { onRelayChange } from "./relay-status";

export type PreviewAudience = "preview" | "recruiter";

export type CareerPreviewState = {
  /** The page as it would publish, photos prepared; null until read. */
  snapshot: PreviewSnapshot | null;
  /** What the chosen audience sees. */
  viewSnapshot: PreviewSnapshot | null;
  publishable: boolean;
  exactLocations: boolean;
  mapSettings: MapSettings | null;
  /** Why there's no preview, or "". */
  error: string;
  /** Names the photos that couldn't be added, or "". */
  leftOut: string;
  audience: PreviewAudience;
  setAudience: (audience: PreviewAudience) => void;
  /** The job open in the preview. */
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
};

const PreviewContext = createContext<CareerPreviewState | null>(null);

/** The preview's state, or null when the app isn't previewing. */
export function useCareerPreview(): CareerPreviewState | null {
  return useContext(PreviewContext);
}

type PreviewResponse = { snapshot: PreviewSnapshot; publishable: boolean; exactLocations: boolean };

/**
 * While active, reads the publish copy (what a visitor would see) and keeps
 * it fresh, so the preview never shows the owner's private records.
 */
export function CareerPreviewProvider({ active, revision, children }: { active: boolean; revision: number; children: ReactNode }) {
  const [loaded, setLoaded] = useState<PreviewResponse | null>(null);
  const [mapSettings, setMapSettings] = useState<MapSettings | null>(null);
  const [error, setError] = useState("");
  const [leftOut, setLeftOut] = useState("");
  const [audience, setAudience] = useState<PreviewAudience>("preview");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Goes up when another window asks for a fresh copy.
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (!active) return;
    const again = () => setRefresh((count) => count + 1);
    const channel = new BroadcastChannel(PREVIEW_REFRESH);
    channel.onmessage = again;
    // Page settings saved from the top bar or Settings change what would publish.
    const stop = onRelayChange(again);
    return () => {
      channel.close();
      stop();
    };
  }, [active]);

  useEffect(() => {
    if (!active) {
      setLoaded(null);
      setSelectedId(null);
      setAudience("preview");
      return;
    }
    let live = true;
    void (async () => {
      try {
        const response = await fetch("/api/work-map/preview");
        if (!response.ok) {
          const body = (await response.json().catch(() => ({}))) as { error?: string };
          if (!live) return;
          setLoaded(null);
          setError(
            body.error === "slug-required"
              ? "Save a page address in Publication settings before previewing."
              : body.error === "sections-required"
                ? "Choose at least one section in publication settings before previewing."
                : "Could not build the preview.",
          );
          return;
        }
        const body = (await response.json()) as PreviewResponse;
        // The photos as they'll publish: prepared here, then put in as the server would.
        const embedded = embedPublicPhotos(body.snapshot, await preparePublicPhotos(body.snapshot));
        if (!live) return;
        if (!embedded.ok) {
          setLoaded(null);
          setError("Too many photos to publish at once. Make some role photos private, or take some tools off your career page.");
          return;
        }
        setError("");
        setLeftOut(photosLeftOutNote(embedded.leftOut));
        setLoaded({ ...body, snapshot: embedded.value });
      } catch {
        if (live) setError("Could not build the preview.");
      }
    })();
    void fetch("/api/maps")
      .then(async (response) => {
        const body = (await response.json()) as { settings?: MapSettings };
        if (live && body.settings) setMapSettings(body.settings);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [active, revision, refresh]);

  const viewSnapshot = useMemo(
    () => (loaded ? (audience === "recruiter" ? recruiterWorkMapSnapshot(loaded.snapshot, loaded.exactLocations) : loaded.snapshot) : null),
    [audience, loaded],
  );

  const value = useMemo<CareerPreviewState | null>(
    () =>
      active
        ? {
            snapshot: loaded?.snapshot ?? null,
            viewSnapshot,
            publishable: loaded?.publishable ?? false,
            exactLocations: loaded?.exactLocations ?? false,
            mapSettings,
            error,
            leftOut,
            audience,
            setAudience,
            selectedId,
            setSelectedId,
          }
        : null,
    [active, audience, error, leftOut, loaded, mapSettings, selectedId, viewSnapshot],
  );

  return <PreviewContext.Provider value={value}>{children}</PreviewContext.Provider>;
}
