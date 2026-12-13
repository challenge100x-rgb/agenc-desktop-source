/** How long is left to review a delivery, and which warning is due. */
import { describe, expect, it } from "vitest";
import { plainDuration, reviewTimeLeft, reviewWarningMark, reviewWarningNotice } from "./reviewWarnings.js";

const HOUR = 3_600_000;
const NOW = 1_800_000_000_000;

describe("review warnings", () => {
  it("is due with 12 hours left, then with 1 hour left, and never after the end", () => {
    expect(reviewWarningMark(NOW + 13 * HOUR, NOW)).toBeNull();
    expect(reviewWarningMark(NOW + 12 * HOUR, NOW)).toBe("12h");
    expect(reviewWarningMark(NOW + 2 * HOUR, NOW)).toBe("12h");
    expect(reviewWarningMark(NOW + HOUR, NOW)).toBe("1h");
    expect(reviewWarningMark(NOW + 60_000, NOW)).toBe("1h");
    expect(reviewWarningMark(NOW, NOW)).toBeNull();
    expect(reviewWarningMark(NOW - HOUR, NOW)).toBeNull();
  });

  it("says the time left in plain words", () => {
    expect(plainDuration(30_000)).toBe("less than a minute");
    expect(plainDuration(60_000)).toBe("1 minute");
    expect(plainDuration(40 * 60_000)).toBe("40 minutes");
    expect(plainDuration(HOUR)).toBe("1 hour");
    expect(plainDuration(11 * HOUR + 20 * 60_000)).toBe("11 hours 20 minutes");
    expect(plainDuration(51 * HOUR)).toBe("2 days 3 hours");
    expect(plainDuration(48 * HOUR)).toBe("2 days");
  });

  it("stands out in the Jobs list under 12 hours", () => {
    expect(reviewTimeLeft(NOW + 40 * HOUR, NOW)).toEqual({ text: "Review time left: 1 day 16 hours", warn: false });
    expect(reviewTimeLeft(NOW + 12 * HOUR, NOW)).toEqual({ text: "Review time left: 12 hours", warn: false });
    expect(reviewTimeLeft(NOW + 11 * HOUR + 59 * 60_000, NOW)).toEqual({ text: "Review time left: 11 hours 59 minutes", warn: true });
    expect(reviewTimeLeft(NOW + 45 * 60_000, NOW)).toEqual({ text: "Review time left: 45 minutes", warn: true });
    expect(reviewTimeLeft(NOW - 1, NOW).warn).toBe(true);
  });

  it("names no job in the notification and says what happens when nobody answers", () => {
    expect(reviewWarningNotice("12h", NOW + 12 * HOUR, NOW)).toEqual({
      title: "12 hours left to review a delivery",
      body: "If nobody answers, it is accepted and paid by itself in 12 hours. Open the job in Market.",
    });
    expect(reviewWarningNotice("1h", NOW + 59 * 60_000, NOW).title).toBe("1 hour left to review a delivery");
  });

  it("names the time really left when a warning comes late", () => {
    // The app opens 30 minutes before the end: the title and the text both say 30 minutes.
    expect(reviewWarningNotice("1h", NOW + 30 * 60_000, NOW)).toEqual({
      title: "30 minutes left to review a delivery",
      body: "If nobody answers, it is accepted and paid by itself in 30 minutes. Open the job in Market.",
    });
    expect(reviewWarningNotice("12h", NOW + 5 * HOUR + 20 * 60_000, NOW).title).toBe("5 hours left to review a delivery");
    expect(reviewWarningNotice("12h", NOW + HOUR + 10 * 60_000, NOW).title).toBe("1 hour left to review a delivery");
    expect(reviewWarningNotice("1h", NOW + 20_000, NOW).title).toBe("Less than a minute left to review a delivery");
  });
});
