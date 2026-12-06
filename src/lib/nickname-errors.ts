import type { CommandError } from "@/types/command";

export function errorField(error: CommandError | null) {
  if (error?.kind !== "Validation") return null;
  if (/^(Enter a nickname|Nicknames can be|A nickname named)/.test(error.message)) return "name";
  if (/^(Enter a pattern|Patterns can be|That regex isn't valid)/.test(error.message)) return "pattern";
  return null;
}
