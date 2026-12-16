import { describe, expect, it } from "vitest";
import { preparePlan, prepareTask } from "../core/career-management";
import { createApp } from "./app";
import { openDatabase } from "./db";

type Plan = { id: string; title: string; outcome: string; horizon: string; tasks: Array<{ id: string; title: string; due_on: string | null; status: string }> };

describe("reading a plan submission", () => {
  it("is the same for adding and changing", () => {
    expect(preparePlan({ title: "  Lead a team ", outcome: " Manage five " })).toEqual({
      ok: true,
      value: { title: "Lead a team", outcome: "Manage five", horizon: null, tasks: null },
    });
    expect(preparePlan({ title: "", outcome: "x" })).toEqual({ ok: false, error: "title-required" });
    expect(preparePlan(null)).toEqual({ ok: false, error: "title-required" });
    const withTasks = preparePlan({ title: "P", tasks: [{ title: "Ask" }, { title: "" }, "junk"] });
    expect(withTasks.ok && withTasks.value.tasks).toEqual([{ title: "Ask", dueOn: null }]);
  });
});

describe("career plans can be added, changed and removed", () => {
  const setup = () => {
    const db = openDatabase(":memory:");
    const app = createApp(db);
    const json = (method: string, body: unknown) => ({
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const plans = async () =>
      ((await (await app.request("/api/career-management")).json()) as { plans: Plan[] }).plans;
    return { db, app, json, plans };
  };

  it("changes a plan with the fields that add it, keeping what was not sent", async () => {
    const { db, app, json, plans } = setup();
    try {
      const created = await app.request(
        "/api/plans",
        json("POST", { title: "Lead", outcome: "Team of 3", horizon: "90 days", tasks: [{ title: "Ask boss" }] }),
      );
      expect(created.status).toBe(201);
      const { plan } = (await created.json()) as { plan: Plan };

      const changed = await app.request(`/api/plans/${plan.id}`, json("PUT", { title: "Lead a shift", outcome: "Team of 5" }));
      expect(changed.status).toBe(200);
      const [after] = await plans();
      expect(after).toMatchObject({ title: "Lead a shift", outcome: "Team of 5", horizon: "90 days" });
      expect(after.tasks.map((task) => task.title)).toEqual(["Ask boss"]);

      await app.request(`/api/plans/${plan.id}`, json("PUT", { title: "Lead a shift", tasks: [{ title: "Shadow" }] }));
      expect((await plans())[0].tasks.map((task) => task.title)).toEqual(["Shadow"]);
      // Leaving the outcome or the title out keeps them; sending them changes them.
      expect((await plans())[0].outcome).toBe("Team of 5");
      expect((await app.request(`/api/plans/${plan.id}`, json("PUT", { outcome: "Team of 6" }))).status).toBe(200);
      expect((await plans())[0]).toMatchObject({ title: "Lead a shift", outcome: "Team of 6" });
      await app.request(`/api/plans/${plan.id}`, json("PUT", { outcome: "" }));
      expect((await plans())[0].outcome).toBe("");
      expect((await app.request(`/api/plans/${plan.id}`, json("PUT", { title: "  " }))).status).toBe(400);
    } finally {
      db.close();
    }
  });

  it("refuses an empty title and an unknown plan", async () => {
    const { db, app, json } = setup();
    try {
      const { plan } = (await (await app.request("/api/plans", json("POST", { title: "Lead" }))).json()) as { plan: Plan };
      expect((await app.request(`/api/plans/${plan.id}`, json("PUT", { title: " " }))).status).toBe(400);
      expect((await app.request("/api/plans/nope", json("PUT", { title: "x" }))).status).toBe(404);
      expect((await app.request("/api/plans/nope", { method: "DELETE" })).status).toBe(404);
    } finally {
      db.close();
    }
  });

  it("removes a plan and its tasks", async () => {
    const { db, app, json, plans } = setup();
    try {
      const { plan } = (await (
        await app.request("/api/plans", json("POST", { title: "Lead", tasks: [{ title: "Ask" }] }))
      ).json()) as { plan: Plan };
      expect((await app.request(`/api/plans/${plan.id}`, { method: "DELETE" })).status).toBe(200);
      expect(await plans()).toEqual([]);
      const tasks = db.prepare("SELECT COUNT(*) AS n FROM career_tasks").get() as { n: number };
      expect(tasks.n).toBe(0);
    } finally {
      db.close();
    }
  });
});

describe("tasks are added, changed and removed one at a time", () => {
  const setup = () => {
    const db = openDatabase(":memory:");
    const app = createApp(db);
    const json = (method: string, body: unknown) => ({
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const plans = async () =>
      ((await (await app.request("/api/career-management")).json()) as { plans: Plan[] }).plans;
    const makePlan = async (tasks: Array<{ title: string; dueOn?: string }>) =>
      ((await (await app.request("/api/plans", json("POST", { title: "Lead", tasks }))).json()) as { plan: Plan })
        .plan;
    return { db, app, json, plans, makePlan };
  };

  it("reads a task the same way for adding and changing", () => {
    expect(prepareTask({ title: " Call ", dueOn: " 2026-12-15 " })).toEqual({
      ok: true,
      value: { title: "Call", dueOn: "2026-12-15", status: "todo" },
    });
    expect(prepareTask({ title: "" })).toEqual({ ok: false, error: "title-required" });
    expect(prepareTask({ title: "x", status: "later" })).toEqual({ ok: false, error: "status-invalid" });
    const blank = prepareTask({ title: "x", dueOn: "" });
    expect(blank.ok && blank.value.dueOn).toBeNull();
  });

  it("refuses a status that isn't text instead of resetting it to todo", () => {
    for (const status of [5, true, null, {}]) {
      expect(prepareTask({ title: "x", status })).toEqual({ ok: false, error: "status-invalid" });
    }
    // Left out, a status still means todo.
    expect(prepareTask({ title: "x" })).toMatchObject({ ok: true, value: { status: "todo" } });
  });

  it("starts a new task as todo whatever status is sent", async () => {
    const { db, app, json, makePlan } = setup();
    try {
      const plan = await makePlan([]);
      const res = await app.request(`/api/plans/${plan.id}/tasks`, json("POST", { title: "Call", status: "done" }));
      expect(res.status).toBe(201);
      expect(((await res.json()) as { task: { status: string } }).task.status).toBe("todo");
    } finally {
      db.close();
    }
  });

  it("adds one task to a plan", async () => {
    const { db, app, json, plans, makePlan } = setup();
    try {
      const plan = await makePlan([{ title: "Ask boss" }]);
      const res = await app.request(
        `/api/plans/${plan.id}/tasks`,
        json("POST", { title: "Call Jefferson", dueOn: "2026-12-15" }),
      );
      expect(res.status).toBe(201);
      const { task } = (await res.json()) as { task: Record<string, unknown> };
      expect(task).toMatchObject({ planId: plan.id, title: "Call Jefferson", dueOn: "2026-12-15", status: "todo" });
      const [after] = await plans();
      expect(after.tasks.map((t) => t.title)).toEqual(["Ask boss", "Call Jefferson"]);
      expect(after.tasks[1]).toMatchObject({ due_on: "2026-12-15", status: "todo" });
    } finally {
      db.close();
    }
  });

  it("changes one task and leaves the others alone", async () => {
    const { db, app, json, plans, makePlan } = setup();
    try {
      const plan = await makePlan([{ title: "A", dueOn: "2026-12-20" }, { title: "B" }]);
      const [a, b] = (await plans())[0].tasks;
      expect((await app.request(`/api/tasks/${b.id}`, json("PUT", { status: "done" }))).status).toBe(200);
      const res = await app.request(`/api/tasks/${a.id}`, json("PUT", { title: "A2" }));
      expect(res.status).toBe(200);
      expect(((await res.json()) as { task: { title: string } }).task.title).toBe("A2");
      const after = (await plans()).find((p) => p.id === plan.id)!.tasks;
      expect(after[0]).toMatchObject({ id: a.id, title: "A2", due_on: "2026-12-20" });
      expect(after[1]).toMatchObject({ id: b.id, title: "B", status: "done" });
    } finally {
      db.close();
    }
  });

  it("removes one task", async () => {
    const { db, app, plans, makePlan } = setup();
    try {
      await makePlan([{ title: "A" }, { title: "B" }]);
      const [a] = (await plans())[0].tasks;
      expect((await app.request(`/api/tasks/${a.id}`, { method: "DELETE" })).status).toBe(200);
      const after = await plans();
      expect(after).toHaveLength(1);
      expect(after[0].tasks.map((t) => t.title)).toEqual(["B"]);
    } finally {
      db.close();
    }
  });

  it("refuses unknown tasks and plans", async () => {
    const { db, app, json, plans, makePlan } = setup();
    try {
      await makePlan([{ title: "A" }]);
      const [a] = (await plans())[0].tasks;
      expect((await app.request("/api/plans/nope/tasks", json("POST", { title: "x" }))).status).toBe(404);
      expect((await app.request("/api/tasks/nope", json("PUT", { title: "x" }))).status).toBe(404);
      expect((await app.request("/api/tasks/nope", { method: "DELETE" })).status).toBe(404);
      expect((await app.request(`/api/tasks/${a.id}`, json("PUT", { title: "  " }))).status).toBe(400);
    } finally {
      db.close();
    }
  });
});
