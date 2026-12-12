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

export const ownerError = (value: string) => (value.trim() ? textError(value, "the account owner") : undefined);

const LINE_AMOUNT_MAX = 9223372036854775807n;

export const lineAmountError = (value: string): string | undefined => {
  const match = /^(-?)\$?(\d+)(?:\.(\d{1,5}))?$/.exec(value.startsWith("$-") ? `-${value.slice(2)}` : value);
  if (!match) return "Enter an amount like 4.99 or -1.00.";
  const [, sign, whole, fraction = ""] = match;
  if (/[1-9]/.test(fraction.slice(2))) return "Use whole cents, like 4.99.";
  const cents = BigInt(whole) * 100n + BigInt(fraction.slice(0, 2).padEnd(2, "0"));
  if (sign ? cents > LINE_AMOUNT_MAX + 1n : cents > LINE_AMOUNT_MAX) return "That amount is too large.";
};
