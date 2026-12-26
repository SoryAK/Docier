import { describe, expect, it } from "vitest";
import { prepareEvent } from "./schedule-events";

describe("prepareEvent", () => {
  it("reads an all-day event that spans days", () => {
    expect(prepareEvent({ title: "  Training ", first: "2026-12-21", last: "2027-01-01", allDay: true, roleId: "r1", note: "On site" })).toEqual({
      ok: true,
      value: { title: "Training", first: "2026-12-21", last: "2027-01-01", start: null, end: null, roleId: "r1", note: "On site" },
    });
  });

  it("reads a timed event on one day, and a missing last day is the first", () => {
    expect(prepareEvent({ title: "Benefits call", first: "2026-12-17", allDay: false, start: "13:00", end: "13:30" })).toEqual({
      ok: true,
      value: { title: "Benefits call", first: "2026-12-17", last: "2026-12-17", start: "13:00", end: "13:30", roleId: null, note: "" },
    });
  });

  it("refuses what can't be an event", () => {
    expect(prepareEvent({ title: " ", first: "2026-12-17", allDay: true })).toEqual({ ok: false, error: "event-title-missing" });
    expect(prepareEvent({ title: "A", first: "2026-02-30", allDay: true })).toEqual({ ok: false, error: "event-day-invalid" });
    expect(prepareEvent({ title: "A", first: "2026-12-17", last: "nope", allDay: true })).toEqual({ ok: false, error: "event-day-invalid" });
    expect(prepareEvent({ title: "A", first: "2026-12-17", last: "2026-12-16", allDay: true })).toEqual({ ok: false, error: "event-order-invalid" });
    expect(prepareEvent({ title: "A", first: "2026-12-17", allDay: false, start: "25:00", end: "13:00" })).toEqual({ ok: false, error: "event-time-invalid" });
    expect(prepareEvent({ title: "A", first: "2026-12-17", allDay: false, start: "13:00" })).toEqual({ ok: false, error: "event-time-invalid" });
    // On one day, the end comes after the start.
    expect(prepareEvent({ title: "A", first: "2026-12-17", allDay: false, start: "13:00", end: "12:00" })).toEqual({ ok: false, error: "event-time-invalid" });
  });

  it("lets a timed event that spans days end earlier in the day than it starts", () => {
    const read = prepareEvent({ title: "Conference", first: "2026-12-17", last: "2026-12-18", allDay: false, start: "18:00", end: "10:00" });
    expect(read.ok).toBe(true);
  });

  it("refuses a title or a note that is too long, instead of cutting it short", () => {
    const base = { first: "2026-12-21", allDay: true };
    expect(prepareEvent({ ...base, title: "T".repeat(200) })).toMatchObject({ ok: true });
    expect(prepareEvent({ ...base, title: "T".repeat(201) })).toEqual({ ok: false, error: "event-title-long" });
    expect(prepareEvent({ ...base, title: "Training", note: "N".repeat(2000) })).toMatchObject({ ok: true });
    expect(prepareEvent({ ...base, title: "Training", note: "N".repeat(2001) })).toEqual({ ok: false, error: "event-note-long" });
  });

  it("caps an event at a year", () => {
    expect(prepareEvent({ title: "A", first: "2026-01-01", last: "2027-01-02", allDay: true })).toEqual({ ok: false, error: "event-order-invalid" });
    expect(prepareEvent({ title: "A", first: "2026-01-01", last: "2026-12-31", allDay: true }).ok).toBe(true);
  });
});
