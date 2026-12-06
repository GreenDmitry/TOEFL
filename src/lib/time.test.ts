import { describe, expect, it } from "vitest";
import { startOfDayInTz, startOfMonthInTz } from "./time";

describe("startOfDayInTz", () => {
  it("UTC", () => {
    expect(startOfDayInTz("UTC", new Date("2026-12-06T22:30:00Z")).toISOString()).toBe("2026-12-06T00:00:00.000Z");
  });
  it("ahead of UTC crosses the date line", () => {
    // 22:30Z on 6 Dec is 00:30 on 7 Dec in Jerusalem (UTC+2 in winter)
    expect(startOfDayInTz("Asia/Jerusalem", new Date("2026-12-06T22:30:00Z")).toISOString()).toBe(
      "2026-12-06T22:00:00.000Z",
    );
  });
  it("behind UTC", () => {
    expect(startOfDayInTz("America/New_York", new Date("2026-12-07T03:00:00Z")).toISOString()).toBe(
      "2026-12-06T05:00:00.000Z",
    );
  });
  it("DST transition day", () => {
    // US DST starts 8 Mar 2026; midnight is still EST (UTC-5)
    expect(startOfDayInTz("America/New_York", new Date("2026-03-08T20:00:00Z")).toISOString()).toBe(
      "2026-03-08T05:00:00.000Z",
    );
  });
});

describe("startOfMonthInTz", () => {
  it("works across zones", () => {
    expect(startOfMonthInTz("UTC", new Date("2026-12-06T10:00:00Z")).toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(startOfMonthInTz("Asia/Jerusalem", new Date("2026-12-06T10:00:00Z")).toISOString()).toBe(
      "2026-11-30T22:00:00.000Z",
    );
  });
});
