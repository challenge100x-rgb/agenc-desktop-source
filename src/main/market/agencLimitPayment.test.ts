import { describe, expect, it, vi } from "vitest";
import { AGENC_LIMIT_LINE, agencLimitEndsLine, agencLimitRefusal, type MarketCallResult } from "../../shared/market.js";
import { AGENC_LIMIT_PAYMENT_WAIT_MS, agencLimitAskDue, agencLimitForPayment, withAgencLimit } from "./marketHost.js";

const NOW = Date.UTC(2026, 11, 12, 16, 0, 0);
const UNTIL = Date.UTC(2026, 11, 13, 0, 0, 0);
const OLD = "The network could not be reached. Try again in a moment.";
const offline: MarketCallResult = { ok: false, error: { code: "NETWORK", message: OLD, retryable: true } };

function agenc(until: number, on = true) {
  const limitUntil = vi.fn(async () => until);
  return { onAgencConnection: () => on, limitUntil };
}

describe("a payment that fails on AgenC's daily connection limit", () => {
  it("says the limit and when it ends, keeping the refusal's code, for a yes that failed for the network", async () => {
    const ask = agenc(UNTIL);
    const answer = await withAgencLimit("approvals.decide", { approvalId: "q1", approve: true }, offline, ask, () => NOW);
    expect(ask.limitUntil).toHaveBeenCalledTimes(1);
    expect(answer).toEqual({
      ok: false,
      error: { code: "NETWORK", retryable: true, message: agencLimitEndsLine(UNTIL, NOW), agencLimitUntil: UNTIL },
    });
    expect(answer.ok === false && answer.error.message.startsWith(AGENC_LIMIT_LINE)).toBe(true);
  });

  it("keeps the old words when the limit is not why, or no answer came", async () => {
    for (const until of [0, NOW - 1]) {
      expect(await withAgencLimit("approvals.decide", { approvalId: "q1", approve: true }, offline, agenc(until), () => NOW)).toBe(offline);
    }
    const failing = { onAgencConnection: () => true, limitUntil: async () => { throw new Error("no answer"); } };
    expect(await withAgencLimit("approvals.decide", { approvalId: "q1", approve: true }, offline, failing, () => NOW)).toBe(offline);
  });

  it("asks nothing for other failures, a decline, other requests, a success, or a connection of the person's own", async () => {
    const cases: readonly [string, unknown, MarketCallResult, boolean][] = [
      ["approvals.decide", { approvalId: "q1", approve: true }, { ok: false, error: { code: "INSUFFICIENT_FUNDS", message: "Not enough money." } }, true],
      ["approvals.decide", { approvalId: "q1", approve: false }, offline, true],
      ["market.hire", { approve: true }, offline, true],
      ["overview", {}, offline, true],
      ["approvals.decide", { approvalId: "q1", approve: true }, { ok: true, result: { job: null } }, true],
      ["approvals.decide", { approvalId: "q1", approve: true }, offline, false],
    ];
    for (const [method, params, result, on] of cases) {
      const ask = agenc(UNTIL, on);
      expect(await withAgencLimit(method, params, result, ask, () => NOW)).toBe(result);
      expect(ask.limitUntil).not.toHaveBeenCalled();
    }
  });

  it("changes only the words: the refusal is otherwise the wallet's own", () => {
    const refusal = agencLimitRefusal({ code: "NETWORK", message: OLD }, UNTIL, NOW);
    expect(Object.keys(refusal).sort()).toEqual(["agencLimitUntil", "code", "message"]);
    expect(refusal.code).toBe("NETWORK");
  });
});

describe("when the limit ends, in the person's own time", () => {
  const time = (at: number) => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(new Date(at));
  const localDay = (at: number) => { const d = new Date(at); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };

  it("names the local time, and tomorrow or the weekday when it is not today", () => {
    const start = new Date(2026, 11, 12, 10, 0).getTime();
    const sameDay = new Date(2026, 11, 12, 18, 30).getTime();
    const nextDay = new Date(2026, 11, 13, 8, 0).getTime();
    const later = new Date(2026, 11, 15, 8, 0).getTime();
    expect(localDay(sameDay)).toBe(localDay(start));
    expect(agencLimitEndsLine(sameDay, start, "en-US")).toBe(`${AGENC_LIMIT_LINE} The limit ends at ${time(sameDay)} your time.`);
    expect(agencLimitEndsLine(nextDay, start, "en-US")).toBe(`${AGENC_LIMIT_LINE} The limit ends at ${time(nextDay)} tomorrow your time.`);
    expect(agencLimitEndsLine(later, start, "en-US")).toBe(`${AGENC_LIMIT_LINE} The limit ends at ${time(later)} on Tuesday your time.`);
  });

  it("is 00:00 UTC said in local time for the limit's real end", () => {
    const line = agencLimitEndsLine(UNTIL, NOW, "en-US");
    expect(line).toContain(time(UNTIL));
    expect(line).not.toMatch(/SOL|lamport|rpc/i);
  });
});

describe("how long a failed payment waits for the limit's answer", () => {
  it("gives up after 8 seconds and keeps the old words when no answer comes", async () => {
    vi.useFakeTimers();
    try {
      let settled = false;
      const result = agencLimitForPayment(() => 0, () => new Promise<void>(() => {})).then((until) => { settled = true; return until; });
      await vi.advanceTimersByTimeAsync(AGENC_LIMIT_PAYMENT_WAIT_MS - 1);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await result).toBe(0);
      expect(AGENC_LIMIT_PAYMENT_WAIT_MS).toBe(8_000);
    } finally { vi.useRealTimers(); }
  });

  it("takes an answer that comes in time, and does not wait the 8 seconds for it", async () => {
    vi.useFakeTimers();
    try {
      let until = 0;
      const ask = () => new Promise<void>((done) => setTimeout(() => { until = UNTIL; done(); }, 2_000));
      const result = agencLimitForPayment(() => until, ask);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await result).toBe(UNTIL);
    } finally { vi.useRealTimers(); }
  });

  it("asks nothing when the limit is known already, and keeps the old words when the question fails", async () => {
    const ask = vi.fn(() => null);
    expect(await agencLimitForPayment(() => UNTIL, ask)).toBe(UNTIL);
    expect(ask).not.toHaveBeenCalled();
    expect(await agencLimitForPayment(() => 0, () => Promise.reject(new Error("no answer")))).toBe(0);
  });

  it("asks again for a payment 5 seconds after the last answer, not after the minute reads wait", () => {
    // The limit was not reached 10 seconds ago; a payment fails now. Reads would wait the minute, the payment asks.
    expect(agencLimitAskDue(NOW - 10_000, NOW, false)).toBe(false);
    expect(agencLimitAskDue(NOW - 10_000, NOW, true)).toBe(true);
    expect(agencLimitAskDue(NOW - 4_000, NOW, true)).toBe(false);
    expect(agencLimitAskDue(NOW - 60_000, NOW, false)).toBe(true);
  });
});
