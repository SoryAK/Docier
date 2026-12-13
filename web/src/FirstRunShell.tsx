import type { ReactNode } from "react";
import { FirstRunNav } from "./HomeNav";
import { StatusBar } from "./StatusBar";
import { FirstRunBar } from "./WindowBar";
import "./home.css";

/**
 * First run is a page inside Home's frame: the same top bar, side panel and
 * status bar, with the step in the main area. The window looks the same from
 * the first screen to the last.
 */
export function FirstRunShell({ step, total, children }: { step: number; total: number; children: ReactNode }) {
  return (
    <div className="home is-first-run">
      <div className="home-sheet is-home is-bio-hidden is-panel-closed is-first-run">
        <FirstRunBar />
        <section className="home-card home-history" aria-label="Menu">
          <FirstRunNav step={step} total={total} />
        </section>
        <main className="home-card home-stage first-run-stage">{children}</main>
      </div>
      <StatusBar hasCareer={false} onNotice={() => {}} />
    </div>
  );
}
