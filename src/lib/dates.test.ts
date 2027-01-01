import { formatMonth, monthRange, shiftMonth } from "@/lib/dates";

test.each([
  ["2026-10", 1, "2026-11"],
  ["2026-12", 1, "2027-01"],
  ["2026-01", -1, "2025-12"],
  ["2026-03", -14, "2025-01"],
])("%s moved by %i months is %s", (month, by, expected) => {
  expect(shiftMonth(month, by)).toBe(expected);
});

test("a month shows its name and year", () => {
  expect(formatMonth("2026-01")).toBe("January 2026");
});

test.each([
  ["2026-10", "2026-10-01", "2026-10-31"],
  ["2026-04", "2026-04-01", "2026-04-30"],
  ["2027-02", "2027-02-01", "2027-02-28"],
  ["2028-02", "2028-02-01", "2028-02-29"],
  ["2100-02", "2100-02-01", "2100-02-28"],
  ["2026-12", "2026-12-01", "2026-12-31"],
])("%s runs from %s to %s", (month, from, to) => {
  expect(monthRange(month)).toEqual({ from, to });
});
