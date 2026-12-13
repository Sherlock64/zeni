import { lineAmountError } from "@/lib/validation";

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
