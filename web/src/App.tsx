import { useEffect, useState } from "react";
import { needsOnboarding } from "@core/onboarding";
import type { CareerFile } from "@core/career-file";
import { readReviewOnboarding } from "./dev-routes";
import { Home } from "./Home";
import { readEvidenceRole, writeEvidenceRole } from "./onboarding-evidence";
import { Onboarding } from "./Onboarding";
import { RestoredNotice } from "./restored-notice";
import { BootBar } from "./WindowBar";
import type { OnboardingProfileValue } from "./OnboardingProfile";

type Me = {
  occupant: { id: string };
  profile: OnboardingProfileValue & {
    onboardingCompletedAt: string | null;
    welcomeSeenAt?: string | null;
    tourCompletedAt?: string | null;
  };
};

const EMPTY_CAREER: CareerFile = { jobs: [], schools: [], skills: [] };

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [career, setCareer] = useState<CareerFile>(EMPTY_CAREER);
  const [error, setError] = useState<string | null>(null);
  const [careerError, setCareerError] = useState<string | null>(null);
  // Home renders before the career arrives; the welcome card waits for it.
  const [careerReady, setCareerReady] = useState(false);
  const [reviewOnboarding, setReviewOnboarding] = useState(readReviewOnboarding);
  const [focusJobId, setFocusJobId] = useState<string | null>(readEvidenceRole);

  useEffect(() => {
    function onHash() {
      setReviewOnboarding(readReviewOnboarding());
    }
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    void load();
  }, []);

  async function load() {
    try {
      const meRes = await fetch("/api/me");
      if (!meRes.ok) throw new Error(`me ${meRes.status}`);
      setMe((await meRes.json()) as Me);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "load failed");
      return;
    }
    await loadCareer();
  }

  async function loadCareer() {
    try {
      const res = await fetch("/api/history");
      if (!res.ok) throw new Error("Could not load work history.");
      setCareer((await res.json()) as CareerFile);
      setCareerError(null);
    } catch {
      setCareer(EMPTY_CAREER);
      setCareerError("Could not load work history.");
    }
    setCareerReady(true);
  }

  if (error) {
    return (
      <div className="boot">
        <BootBar />
        <h1>Docier</h1>
        <p role="alert">{error}</p>
      </div>
    );
  }

  if (!me) {
    return (
      <div className="boot">
        <BootBar />
        <h1>Docier</h1>
        <p>Checking…</p>
      </div>
    );
  }

  if (needsOnboarding(me.profile) || reviewOnboarding) {
    return (
      <>
        {/* Wherever a restore lands, first run or Home, it says the backup is back. */}
        <RestoredNotice />
        <Onboarding
          initialProfile={me.profile}
          onFinished={(next, exit) => {
            const focus = exit.page === "history" ? (exit.focusJobId ?? null) : null;
            writeEvidenceRole(focus);
            setMe(next);
            setReviewOnboarding(false);
            setFocusJobId(focus);
            window.location.hash = exit.page === "history" ? "#/history" : "#/";
            setCareerReady(false);
            void loadCareer();
          }}
        />
      </>
    );
  }

  return (
    <>
      <RestoredNotice />
      <Home
        initialFocusJobId={focusJobId}
        initialFocusTab={focusJobId ? "evidence" : undefined}
        profile={me.profile}
        career={career}
        careerReady={careerReady}
        careerError={careerError}
        onProfileSaved={(profile) =>
          setMe({
            ...me,
            profile: { ...me.profile, ...profile },
          })
        }
      />
    </>
  );
}
