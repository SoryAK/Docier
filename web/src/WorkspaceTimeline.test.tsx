import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkMapRole } from "@core/work-map";
import { WorkspaceTimeline } from "./WorkspaceTimeline";

afterEach(cleanup);

function role(over: Partial<WorkMapRole> = {}): WorkMapRole {
  return {
    id: "r1",
    kind: "job",
    title: "Technician",
    organization: "Giants Direct",
    locationLabel: "",
    careerGroup: "",
    startDate: "2024-06-01",
    endDate: "",
    isCurrent: false,
    description: "",
    achievements: [],
    factId: null,
    factVersion: null,
    evidenceIds: [],
    claims: [],
    locations: [],
    media: [],
    linkedEvidence: [],
    details: { milestones: [], events: [], notes: [] } as unknown as WorkMapRole["details"],
    ...over,
  };
}

const now = new Date(2026, 11, 1);
const grouped = [
  role({ id: "old", title: "Aide", organization: "Elm House", careerGroup: "Care", startDate: "2010-01-01", endDate: "2012-01-01" }),
  role({ id: "mid", title: "Carer", organization: "Oak Court", careerGroup: "Care", startDate: "2018-01-01", endDate: "2022-01-01" }),
  role({ id: "now", title: "Engineer", organization: "Acme", careerGroup: "Tech", startDate: "2023-01-01", isCurrent: true }),
];
const bar = (name: string | RegExp) => screen.queryByRole("button", { name });

describe("WorkspaceTimeline", () => {
  it("draws a lane per group with the roles in it", () => {
    render(<WorkspaceTimeline roles={grouped} now={now} selectedId={null} onSelect={() => {}} />);
    expect(screen.getByRole("region", { name: "Career timeline" })).not.toBeNull();
    expect(screen.getAllByText("Care").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Tech").length).toBeGreaterThan(0);
    expect(bar(/Carer · Oak Court/)).not.toBeNull();
    expect(bar(/Engineer · Acme/)).not.toBeNull();
  });

  it("selects a role on click and with the keyboard", () => {
    const onSelect = vi.fn();
    render(<WorkspaceTimeline roles={grouped} now={now} selectedId={null} onSelect={onSelect} />);
    fireEvent.click(bar(/Engineer · Acme/)!);
    expect(onSelect).toHaveBeenLastCalledWith("now");
    const first = bar(/Aide · Elm House/)!;
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowRight" });
    const next = bar(/Carer · Oak Court/)!;
    expect(document.activeElement).toBe(next);
    fireEvent.keyDown(next, { key: "Enter" });
    expect(onSelect).toHaveBeenLastCalledWith("mid");
  });

  it("hides a lane with its toggle", async () => {
    render(<WorkspaceTimeline roles={grouped} now={now} selectedId={null} onSelect={() => {}} />);
    const toggle = screen.getByRole("button", { name: "Care" });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(toggle);
    expect(bar(/Carer · Oak Court/)).toBeNull();
    expect(bar(/Engineer · Acme/)).not.toBeNull();
  });

  it("narrows to five years", async () => {
    render(<WorkspaceTimeline roles={grouped} now={now} selectedId={null} onSelect={() => {}} />);
    expect(bar(/Aide · Elm House/)).not.toBeNull();
    // A plain click: this page has no layout, so the range control's tap
    // tracking would credit a pointer press to its first segment, All.
    fireEvent.click(screen.getByRole("radio", { name: "5 years" }));
    expect(bar(/Aide · Elm House/)).toBeNull();
    expect(bar(/Engineer · Acme/)).not.toBeNull();
  });

  it("says when nothing is in view", async () => {
    render(<WorkspaceTimeline roles={grouped} now={now} selectedId={null} onSelect={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Care" }));
    await userEvent.click(screen.getByRole("button", { name: "Tech" }));
    expect(screen.getByText("No roles in this view.")).not.toBeNull();
  });

  it("offers the roles without dates", async () => {
    const onSelect = vi.fn();
    render(
      <WorkspaceTimeline roles={[...grouped, role({ id: "nodate", startDate: "" })]} now={now} selectedId={null} onSelect={onSelect} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "1 role without dates" }));
    expect(onSelect).toHaveBeenCalledWith("nodate");
  });

  it("keeps bar text readable on light and dark lanes", () => {
    render(<WorkspaceTimeline roles={grouped} now={now} selectedId={null} onSelect={() => {}} />);
    // Tech is the newest lane (navy), Care the second (tan).
    expect(bar(/Engineer · Acme/)!.style.getPropertyValue("--lane-ink")).toBe("#fff");
    expect(bar(/Carer · Oak Court/)!.style.getPropertyValue("--lane-ink")).toBe("#0d345e");
  });

  it("keeps a school's label and dashed edge readable on its white fill, on any lane", () => {
    const roles = [
      ...grouped,
      role({ id: "course", kind: "school", title: "Care Certificate", organization: "Elm College", careerGroup: "Care", startDate: "2013-01-01", endDate: "2014-01-01" }),
      role({ id: "uni", kind: "school", title: "BSc", organization: "Acme University", startDate: "2006-01-01", endDate: "2009-01-01" }),
      role({ id: "bootcamp", kind: "school", title: "Bootcamp", organization: "Code School", careerGroup: "Tech", startDate: "2022-01-01", endDate: "2022-06-01" }),
    ];
    render(<WorkspaceTimeline roles={roles} now={now} selectedId={null} onSelect={() => {}} />);
    const contrastWithWhite = (hex: string) => {
      const channels = [1, 3, 5].map((at) => {
        const value = parseInt(hex.slice(at, at + 2), 16) / 255;
        return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 1.05 / (0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]! + 0.05);
    };
    for (const name of [/Care Certificate/, /BSc · Acme University/, /Bootcamp · Code School/]) {
      const school = bar(name)!;
      // The fill is white, so the label is navy, whatever the lane's colour.
      expect(school.style.getPropertyValue("--lane-ink")).toBe("#0d345e");
      // The dashed edge is the lane's colour, darkened on light lanes until it shows on white.
      expect(contrastWithWhite(school.style.getPropertyValue("--lane-edge"))).toBeGreaterThanOrEqual(3);
    }
    // The School lane's own colour already shows on white, so it is kept.
    expect(bar(/BSc · Acme University/)!.style.getPropertyValue("--lane-edge")).toBe("#a78b71");
  });
});

describe("WorkspaceTimeline on Career History", () => {
  const mixed = [...grouped, role({ id: "uni", kind: "school", title: "BSN", organization: "Drexel", startDate: "2006-09-01", endDate: "2010-05-01" })];
  const lane = (name: string) => document.querySelector(`[data-lane-label="${name}"]`)!;

  it("dims bars the filter leaves out", () => {
    render(<WorkspaceTimeline roles={mixed} now={now} selectedId={null} onSelect={() => {}} dimmed={(item) => item.kind === "school"} />);
    expect(bar(/BSN · Drexel/)!.classList.contains("is-dimmed")).toBe(true);
    expect(bar(/Engineer · Acme/)!.classList.contains("is-dimmed")).toBe(false);
  });

  it("drops a bar on another group's lane", () => {
    const onMoveToGroup = vi.fn();
    render(<WorkspaceTimeline roles={mixed} now={now} selectedId={null} onSelect={() => {}} onMoveToGroup={onMoveToGroup} />);
    const data = new Map<string, string>();
    const dataTransfer = { setData: (type: string, value: string) => data.set(type, value), getData: (type: string) => data.get(type) ?? "", effectAllowed: "", dropEffect: "" };
    const engineer = bar(/Engineer · Acme/)!;
    expect(engineer.getAttribute("draggable")).toBe("true");
    fireEvent.dragStart(engineer, { dataTransfer });
    fireEvent.dragOver(lane("Care"), { dataTransfer });
    fireEvent.drop(lane("Care"), { dataTransfer });
    expect(onMoveToGroup).toHaveBeenCalledWith("now", "Care");
    fireEvent.dragStart(bar(/Carer · Oak Court/)!, { dataTransfer });
    fireEvent.drop(lane("Care"), { dataTransfer });
    expect(onMoveToGroup).toHaveBeenCalledTimes(1);
    fireEvent.dragStart(bar(/Carer · Oak Court/)!, { dataTransfer });
    fireEvent.drop(lane("School"), { dataTransfer });
    expect(onMoveToGroup).toHaveBeenLastCalledWith("mid", "");
  });

  it("the eye hides a group from your page", async () => {
    const onTogglePage = vi.fn();
    render(<WorkspaceTimeline roles={mixed} now={now} selectedId={null} onSelect={() => {}} hiddenOnPage={["tech"]} onTogglePage={onTogglePage} />);
    const show = screen.getByRole("button", { name: "Show Tech on your page" });
    expect(show.getAttribute("aria-pressed")).toBe("true");
    expect(lane("Tech").classList.contains("is-off-page")).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Hide Care from your page" }));
    expect(onTogglePage).toHaveBeenCalledWith("care");
    expect(screen.queryByRole("button", { name: /School .*your page/ })).toBeNull();
  });

  it("keeps the eye out of a long group name, which is cut short on its own", () => {
    const long = [role({ id: "rd", title: "Analyst", organization: "Acme", careerGroup: "Research and Development", startDate: "2020-01-01", endDate: "2022-01-01" })];
    render(<WorkspaceTimeline roles={long} now={now} selectedId={null} onSelect={() => {}} onTogglePage={() => {}} />);
    const label = lane("Research and Development").querySelector(".home-ws-lane-label")!;
    const name = label.querySelector(".home-ws-lane-name")!;
    expect(name.textContent).toBe("Research and Development");
    const eye = screen.getByRole("button", { name: "Hide Research and Development from your page" });
    expect(eye.parentElement).toBe(label);
    expect(name.contains(eye)).toBe(false);
  });

  it("Home's timeline has no eye and no dragging", () => {
    render(<WorkspaceTimeline roles={mixed} now={now} selectedId={null} onSelect={() => {}} />);
    expect(screen.queryByRole("button", { name: /your page/ })).toBeNull();
    expect(bar(/Engineer · Acme/)!.getAttribute("draggable")).toBeNull();
  });
});
