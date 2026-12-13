import { useState, type ReactNode } from "react";
import { FirstRunAccount, type FirstRunAccountView } from "./AccountMenu";
import { FirstRunNav } from "./HomeNav";
import { StatusBar } from "./StatusBar";
import { FirstRunBar } from "./WindowBar";
import "./home.css";

/**
 * First run is a page inside Home's frame: the same top bar, side panel and
 * status bar, with the step in the main area. The window looks the same from
 * the first screen to the last. The side panel folds to icons, as on Home.
 */
export function FirstRunShell({
  step,
  total,
  stepLabel,
  account,
  children,
}: {
  step: number;
  total: number;
  stepLabel: string;
  account: FirstRunAccountView;
  children: ReactNode;
}) {
  const [folded, setFolded] = useState(false);
  return (
    <div className="home is-first-run">
      <div
        className={["home-sheet is-home is-bio-hidden is-panel-closed is-first-run", folded ? "is-left-closed has-rail" : ""]
          .filter(Boolean)
          .join(" ")}
      >
        <FirstRunBar menuExpanded={!folded} onMenu={() => setFolded((was) => !was)} />
        {folded ? (
          <section className="home-card home-rail" aria-label="Menu">
            <FirstRunNav step={step} total={total} stepLabel={stepLabel} account={<FirstRunAccount account={account} slim />} slim />
          </section>
        ) : (
          <section className="home-card home-history" aria-label="Menu">
            <FirstRunNav step={step} total={total} stepLabel={stepLabel} account={<FirstRunAccount account={account} slim={false} />} />
          </section>
        )}
        <main className="home-card home-stage first-run-stage">{children}</main>
      </div>
      <StatusBar hasCareer={false} firstRun onNotice={() => {}} />
    </div>
  );
}
