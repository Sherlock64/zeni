import { useId } from "react";
import { InfoHint } from "@/components/info-hint";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { TextFieldProps } from "@/types/ui";

export function TextField({ label, hint: hintText, info, error, announce, action, ...props }: TextFieldProps) {
  const id = useId();
  const hint = !error && hintText;
  const describedBy = [info && `${id}-info`, hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return (
    <div className={action ? "flex min-w-0 flex-wrap items-center gap-3" : "flex flex-col gap-2"}>
      {info ? (
        <div className="flex items-center gap-2">
          <Label htmlFor={id}>{label}</Label>
          <InfoHint label={label} id={`${id}-info`}>
            {info}
          </InfoHint>
        </div>
      ) : (
        <Label htmlFor={id}>{label}</Label>
      )}
      <Input id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy || undefined} {...props} />
      {action}
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role={announce ? "alert" : undefined} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
