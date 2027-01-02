import { describe, expect, it } from "vitest";
import { endBeforeStart, readMonthInput } from "./month-input";

describe("reading a month someone typed", () => {
  it("keeps the stored form", () => {
    expect(readMonthInput("2019-03")).toBe("2019-03");
    expect(readMonthInput("2019-3")).toBe("2019-03");
  });

  it("reads month names, short or long", () => {
    expect(readMonthInput("March 2019")).toBe("2019-03");
    expect(readMonthInput("mar 2019")).toBe("2019-03");
    expect(readMonthInput("Sept. 2021")).toBe("2021-09");
    expect(readMonthInput("Dec, 2020")).toBe("2020-12");
  });

  it("reads month and year in numbers", () => {
    expect(readMonthInput("3/2019")).toBe("2019-03");
    expect(readMonthInput("03/2019")).toBe("2019-03");
    expect(readMonthInput("3/19")).toBe("2019-03");
    expect(readMonthInput("11-2004")).toBe("2004-11");
  });

  it("takes a year alone as that year", () => {
    expect(readMonthInput("2019")).toBe("2019");
  });

  it("leaves blank as blank, and refuses what it can't read", () => {
    expect(readMonthInput("  ")).toBe("");
    expect(readMonthInput("last spring")).toBeNull();
    expect(readMonthInput("13/2019")).toBeNull();
    expect(readMonthInput("2019-00")).toBeNull();
  });
});

describe("an end before its start", () => {
  it("compares the year and month", () => {
    expect(endBeforeStart("2019-03", "2019-02")).toBe(true);
    expect(endBeforeStart("2019-03-15", "2019-03")).toBe(false);
    expect(endBeforeStart("2019-03", "2020")).toBe(false);
    expect(endBeforeStart("2019", "2018")).toBe(true);
    expect(endBeforeStart("", "2018-01")).toBe(false);
    expect(endBeforeStart("2019-03", "2019")).toBe(false);
  });

  it("compares the day when both dates have one", () => {
    expect(endBeforeStart("2020-05-20", "2020-05-19")).toBe(true);
    expect(endBeforeStart("2020-05-20", "2020-05-20")).toBe(false);
    expect(endBeforeStart("2020-05-20", "2020-05-21")).toBe(false);
    // One with a day and one without: only the month both share is compared.
    expect(endBeforeStart("2020-05-20", "2020-05")).toBe(false);
    expect(endBeforeStart("2020-05", "2020-05-01")).toBe(false);
  });
});
