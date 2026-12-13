import { formatCountdown, formatMoney, parseMoney, timeAgo, toInput } from "./format";

describe("money", () => {
  it("parses decimal input into minor units without float errors", () => {
    expect(parseMoney("25.50", "USD")).toBe(2550);
    expect(parseMoney("1,000", "USD")).toBe(100000);
    expect(parseMoney("0.07", "USD")).toBe(7);
    expect(parseMoney("19.99", "USD")).toBe(1999);
  });
  it("rejects bad input", () => {
    for (const bad of ["", "abc", "-5", "0", "1.234", "1e3"]) expect(parseMoney(bad, "USD")).toBeNull();
  });
  it("respects zero-decimal currencies", () => {
    expect(parseMoney("500", "JPY")).toBe(500);
    expect(parseMoney("5.5", "JPY")).toBeNull();
    expect(toInput(500, "JPY")).toBe("500");
  });
  it("formats and round-trips", () => {
    expect(formatMoney(12999, "USD")).toContain("129.99");
    expect(toInput(12999, "USD")).toBe("129.99");
  });
});

describe("time", () => {
  it("formats countdowns", () => {
    expect(formatCountdown(-1)).toBe("expired");
    expect(formatCountdown(65_000)).toBe("1m 05s");
    expect(formatCountdown(3 * 3600_000 + 5 * 60_000)).toBe("3h 05m");
    expect(formatCountdown(6 * 86400_000 + 23 * 3600_000)).toBe("6d 23h");
  });
  it("formats relative time", () => {
    const now = Date.parse("2026-12-11T12:00:00Z");
    expect(timeAgo("2026-12-11T11:59:00Z", now)).toBe("1m ago");
    expect(timeAgo("2026-12-11T09:00:00Z", now)).toBe("3h ago");
  });
});
