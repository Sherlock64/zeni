import type { FieldErrors } from "@/types/ui";

export function masterPasswordErrors(password: string, confirm: string, field = "masterPassword"): FieldErrors {
  const length = [...password].length;
  if (length < 12) return { [field]: "Use at least 12 characters." };
  if (length > 1024) return { [field]: "Use at most 1024 characters." };
  if (confirm !== password) return { [`${field}Confirm`]: "The passwords don't match." };
  return {};
}

export function textError(value: string, what: string) {
  const length = [...value.trim()].length;
  if (length === 0) return `Enter ${what}.`;
  if (length > 100) return "Use at most 100 characters.";
}

const digits = (value: string) => value.replace(/\s/g, "");

export function routingNumberValid(value: string) {
  const number = digits(value);
  if (!/^\d{9}$/.test(number)) return false;
  const weights = [3, 7, 1];
  return [...number].reduce((sum, digit, i) => sum + Number(digit) * weights[i % 3], 0) % 10 === 0;
}

export const accountNumberError = (value: string) => (/^\d{4,17}$/.test(digits(value)) ? undefined : "Use 4 to 17 digits.");

export const routingNumberError = (value: string) =>
  routingNumberValid(value) ? undefined : "Enter a valid 9-digit routing number.";

export const ACCOUNT_NAME_TAKEN = "You already have an account with this name. Choose another.";

export const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const accountNameError = (value: string, taken: string[]) =>
  textError(value, "an account name") ?? (taken.some((name) => sameText(name, value)) ? ACCOUNT_NAME_TAKEN : undefined);

const LINE_AMOUNT_MAX = 1000000000000000n;

export const lineAmountError = (input: string): string | undefined => {
  const value = input.trim();
  const match = /^(-?)\$?(\d+)(?:\.(\d{1,5}))?$/.exec(value.startsWith("$-") ? `-${value.slice(2)}` : value);
  if (!match) return "Enter an amount like 4.99 or -1.00.";
  const [, , whole, fraction = ""] = match;
  if (/[1-9]/.test(fraction.slice(2))) return "Use whole cents, like 4.99.";
  const cents = BigInt(whole) * 100n + BigInt(fraction.slice(0, 2).padEnd(2, "0"));
  if (cents > LINE_AMOUNT_MAX) return "That amount is too large.";
};

export const lineAmountCents = (input: string): number => {
  if (lineAmountError(input)) return 0;
  const value = input.trim();
  const match = /^(-?)\$?(\d+)(?:\.(\d*))?$/.exec(value.startsWith("$-") ? `-${value.slice(2)}` : value);
  if (!match) return 0;
  const cents = Number(match[2]) * 100 + Number((match[3] ?? "").slice(0, 2).padEnd(2, "0"));
  return match[1] ? -cents : cents;
};

const BILL_AMOUNT_MAX = 100000000000;

const withoutSeparators = (value: string) => (/^-?\$?-?\d{1,3}(,\d{3})+(\.\d*)?$/.test(value) ? value.replaceAll(",", "") : value);

export const billAmountCents = (input: string) => lineAmountCents(withoutSeparators(input.trim()));

export const billAmountError = (input: string): string | undefined => {
  const problem = lineAmountError(withoutSeparators(input.trim()));
  if (problem?.startsWith("Use whole cents")) return "Use whole cents, like 49.99.";
  if (problem?.startsWith("Enter")) return "Enter an amount like 49.99.";
  const cents = billAmountCents(input);
  if (cents < 0) return "The amount can't be below zero.";
  if (problem || cents > BILL_AMOUNT_MAX) return "Use at most $1,000,000,000.";
};
