import { type KeyboardEvent, useId, useRef, useState } from "react";
import { CustomColorDialog } from "@/components/custom-color-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InfoHint } from "@/components/info-hint";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { PRIMARY_COLORS, setPrimaryColor, usePrimaryColor } from "@/hooks/use-primary-color";

export function PrimaryColorCard() {
  const id = useId();
  const color = usePrimaryColor();
  const custom = !PRIMARY_COLORS.some((preset) => preset.value === color);
  const [open, setOpen] = useState(false);
  const customSwatch = useRef<HTMLButtonElement>(null);
  const arrowHeld = useRef(false);

  function trackArrow(event: KeyboardEvent) {
    if (event.key.startsWith("Arrow")) arrowHeld.current = event.type === "keydown";
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <h2 id="setting-primary-color" tabIndex={-1}>
            Primary colour
          </h2>
          <InfoHint label="Primary colour" id={`${id}-description`}>
            Saved on this computer.
          </InfoHint>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <RadioGroup
          aria-labelledby="setting-primary-color"
          aria-describedby={`${id}-description`}
          value={custom ? "custom" : color}
          onValueChange={(value) => value !== "custom" && setPrimaryColor(value)}
          onKeyDownCapture={trackArrow}
          onKeyUpCapture={trackArrow}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) arrowHeld.current = false;
          }}
          className="flex flex-wrap gap-x-6 gap-y-3"
        >
          {PRIMARY_COLORS.map(({ name, value }, index) => (
            <div key={value} className="flex items-center gap-2">
              <RadioGroupItem id={`${id}-${value}`} value={value} className="size-8" style={{ backgroundColor: value }} />
              <Label htmlFor={`${id}-${value}`} className="font-normal">
                {name}
                {index === 0 && " (default)"}
              </Label>
            </div>
          ))}
          <div className="flex items-center gap-2">
            <RadioGroupItem
              ref={customSwatch}
              id={`${id}-custom`}
              value="custom"
              className="size-8"
              style={{ background: custom ? color : "var(--rainbow)" }}
              onClick={() => !arrowHeld.current && setOpen(true)}
            />
            <Label htmlFor={`${id}-custom`} className="font-normal">
              Custom
            </Label>
          </div>
        </RadioGroup>
        <CustomColorDialog
          open={open}
          onOpenChange={setOpen}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            customSwatch.current?.focus();
          }}
        />
      </CardContent>
    </Card>
  );
}
