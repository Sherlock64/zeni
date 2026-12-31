import { formatMonth, shiftMonth } from "@/lib/dates";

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
