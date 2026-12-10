import { afterEach, describe, expect, it, vi } from "vitest";
import type { CanvasBoard } from "@core/canvas-board";
import { sharedCanvasSave } from "./RoleCanvas";

const board = (id: string, name: string) => ({ id, name, nodes: [], groups: [] }) as unknown as CanvasBoard;

/** The server's Canvas library, with the same restore rule as server/work-map.ts. */
function fakeServer(start: { revision: number; boards: CanvasBoard[] }) {
  const state = { ...start, restored: 0 };
  const accepted: CanvasBoard[][] = [];
  let beforeLoad: (() => void) | null = null;
  let loadGate: Promise<void> | null = null;
  const restore = (boards: CanvasBoard[]) => {
    state.revision += 1;
    state.restored = state.revision;
    state.boards = boards;
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "/api/work-map") {
      beforeLoad?.();
      beforeLoad = null;
      if (loadGate) await loadGate;
      return Response.json({ studyRevision: state.revision, studyBoards: state.boards, roles: [] });
    }
    const body = JSON.parse(String(init?.body)) as { boards: CanvasBoard[]; revision: number; basedOn?: number };
    if (body.revision < state.restored || (body.basedOn ?? body.revision) < state.restored) {
      return Response.json({ error: "restored" }, { status: 409 });
    }
    if (body.revision !== state.revision) return Response.json({ error: "revision-stale" }, { status: 409 });
    state.revision += 1;
    state.boards = body.boards;
    accepted.push(body.boards);
    return Response.json({ revision: state.revision, roleRevisions: {} });
  });
  return {
    state,
    accepted,
    restore,
    /** Run something just as the window reloads the boards. */
    onNextLoad: (run: () => void) => {
      beforeLoad = run;
    },
    /** Hold the next reload until `release` is called. */
    holdLoads() {
      let release = () => {};
      loadGate = new Promise((done) => {
        release = () => {
          loadGate = null;
          done();
        };
      });
      return () => release();
    },
  };
}

const settle = (save: Promise<void>) => save.catch(() => undefined);

describe("a Canvas window open across a restore", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("doesn't carry a save across a restore that lands between a stale answer and the reload", async () => {
    const hinge = board("a", "Hinge story");
    const server = fakeServer({ revision: 1, boards: [hinge] });
    sharedCanvasSave.start(1, [hinge]);
    // Another window changes the board, so this one's deletion comes back stale...
    server.state.revision = 2;
    server.state.boards = [board("a", "Hinge story, changed")];
    // ...and a backup holding the original is restored just before it reloads.
    // The restored board now matches what this window started from, so a
    // catch-up merge would accept the deletion.
    server.onNextLoad(() => server.restore([hinge]));
    const shown: CanvasBoard[][] = [];
    const stop = sharedCanvasSave.onBoards((boards) => shown.push(boards));

    await settle(sharedCanvasSave.save([]));

    expect(server.accepted).toEqual([]);
    expect(server.state.boards).toEqual([hinge]);
    stop();
  });

  it("drops a save queued while a restore refusal is being handled", async () => {
    const server = fakeServer({ revision: 1, boards: [board("a", "Hinge story")] });
    sharedCanvasSave.start(1);
    server.restore([board("a", "Hinge story, restored")]);
    const release = server.holdLoads();
    const shown: CanvasBoard[][] = [];
    const stop = sharedCanvasSave.onBoards((boards) => shown.push(boards));

    const first = settle(sharedCanvasSave.save([]));
    await vi.waitFor(() => expect(server.state.restored).toBeGreaterThan(0));
    // Made from the same pre-restore boards, while the window is still finding out.
    const queued = settle(sharedCanvasSave.save([board("b", "Made before I knew")]));
    release();
    await Promise.all([first, queued]);

    expect(server.accepted).toEqual([]);
    expect(server.state.boards).toEqual([board("a", "Hinge story, restored")]);
    expect(shown.at(-1)).toEqual([board("a", "Hinge story, restored")]);
    stop();
  });

  it("saves normally once it has caught up with the restore", async () => {
    const server = fakeServer({ revision: 1, boards: [board("a", "Hinge story")] });
    sharedCanvasSave.start(1);
    server.restore([board("a", "Hinge story, restored")]);
    await settle(sharedCanvasSave.save([]));
    await sharedCanvasSave.save([board("a", "Edited after the restore")]);
    expect(server.accepted).toEqual([[board("a", "Edited after the restore")]]);
  });
});
