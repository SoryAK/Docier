import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { TimeFormat } from "@core/clock";
import type { HomeSettings } from "@core/home-settings";

type TimeFormatValue = { format: TimeFormat; setFormat: (format: TimeFormat) => void };

// Outside the app (a card on its own), times read 24-hour.
const TimeFormatContext = createContext<TimeFormatValue>({ format: "24h", setFormat: () => {} });

/** The occupant's time format for every view inside it, loaded from Settings once. */
export function TimeFormatProvider({ children }: { children: ReactNode }) {
  const [format, setFormat] = useState<TimeFormat>("24h");
  useEffect(() => {
    let live = true;
    fetch("/api/home-settings")
      .then((response) => (response.ok ? (response.json() as Promise<{ settings?: HomeSettings }>) : null))
      .then((body) => {
        if (live && body?.settings) setFormat(body.settings.timeFormat);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return <TimeFormatContext.Provider value={{ format, setFormat }}>{children}</TimeFormatContext.Provider>;
}

/** How clock times read: "24h" or "12h". */
export function useTimeFormat(): TimeFormat {
  return useContext(TimeFormatContext).format;
}

/** Tells every view a new time format, after Settings saves it. */
export function useSetTimeFormat(): (format: TimeFormat) => void {
  return useContext(TimeFormatContext).setFormat;
}
