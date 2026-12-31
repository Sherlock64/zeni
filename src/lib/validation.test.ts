import { billAmountCents, billAmountError, lineAmountError } from "@/lib/validation";

const accepted = [
  "4.99",
  "$4.99",
  "-1.00",
  "$-2.50",
  "-$2.50",
  "7",
  "$7",
  "0",
  "12.5",
  "3.000",
  "1.50000",
  "10000000000000.00",
  "-10000000000000.00",
  " 4.99 ",
  "  -1.00",
];

const rejected = [
  "",
  " ",
  "abc",
  "$",
  "-",
  "$$5",
  ".5",
  "-.5",
  "1.",
  "+5",
  "$ 5",
  "1,000.00",
  "--1",
  "1.2.3",
  "1.005",
  "0.001",
  "1.000001",
  "10000000000000.01",
  "-10000000000000.01",
  "92233720368547758.07",
  "99999999999999999999",
];

test("lineAmountError accepts what money.rs accepts and rejects the rest", () => {
  for (const text of accepted) expect(lineAmountError(text), text).toBeUndefined();
  for (const text of rejected) expect(lineAmountError(text), JSON.stringify(text)).toEqual(expect.any(String));
});

test("lineAmountError gives a message that says what to type", () => {
  expect(lineAmountError("abc")).toMatch(/\d/);
  expect(lineAmountError("1.005")).not.toBe(lineAmountError("abc"));
});

test.each([
  ["0", 0],
  [" 49.99 ", 4999],
  ["$1,234.5", 123450],
  ["1,234,567", 123456700],
  ["1000000000", 100000000000],
])("a bill amount of %s is %i cents", (typed, cents) => {
  expect(billAmountError(typed)).toBeUndefined();
  expect(billAmountCents(typed)).toBe(cents);
});

test.each([
  ["", "Enter an amount like 49.99."],
  ["12,34", "Enter an amount like 49.99."],
  ["1,2345", "Enter an amount like 49.99."],
  ["1.234,56", "Enter an amount like 49.99."],
  ["4.999", "Use whole cents, like 49.99."],
  ["-5", "The amount can't be below zero."],
  ["1000000000.01", "Use at most $1,000,000,000."],
  ["99999999999999999999", "Use at most $1,000,000,000."],
])("a bill amount of '%s' is refused", (typed, why) => {
  expect(billAmountError(typed)).toBe(why);
});
