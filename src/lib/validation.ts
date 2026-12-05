import type { FieldErrors } from "@/types/ui";

// Mirrors the backend's rules for fast feedback; the backend still validates. Counts characters, not UTF-16 units.
export function masterPasswordErrors(password: string, confirm: string, field = "masterPassword"): FieldErrors {
  const length = [...password].length;
  if (length < 12) return { [field]: "Use at least 12 characters." };
  if (length > 1024) return { [field]: "Use at most 1024 characters." };
  if (confirm !== password) return { [`${field}Confirm`]: "The passwords don't match." };
  return {};
}

// Account fields, by the rules of src-tauri/src/accounts.rs.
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

// The owner may be blank (no owner).
export const ownerError = (value: string) => (value.trim() ? textError(value, "the account owner") : undefined);
