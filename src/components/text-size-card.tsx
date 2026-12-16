import { useId } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InfoHint } from "@/components/info-hint";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { setTextSize, TEXT_SIZES, useMaxTextSize, useTextSize } from "@/hooks/use-text-size";
import type { TextSize } from "@/types/ui";

export function TextSizeCard() {
  const id = useId();
  const size = useTextSize();
  const max = useMaxTextSize();
  const limited = max < TEXT_SIZES[TEXT_SIZES.length - 1];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <h2 id="setting-text-size" tabIndex={-1}>
            Text size
          </h2>
          <InfoHint label="Text size" id={`${id}-description`}>
            Saved on this computer. Shortcuts: Ctrl+= or Ctrl++ makes text bigger, Ctrl+- smaller, Ctrl+0 resets it to
            100%.
          </InfoHint>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <RadioGroup
          aria-labelledby="setting-text-size"
          aria-describedby={limited ? `${id}-description ${id}-limit` : `${id}-description`}
          value={String(size)}
          onValueChange={(value) => setTextSize(Number(value) as TextSize)}
          className="flex flex-wrap gap-x-6 gap-y-2"
        >
          {TEXT_SIZES.map((choice) => (
            <div key={choice} className="flex items-center gap-2">
              <RadioGroupItem
                id={`${id}-${choice}`}
                value={String(choice)}
                disabled={choice > max}
                className="border-muted-foreground"
              />
              <Label htmlFor={`${id}-${choice}`} className="font-normal">
                {choice}%{choice === 100 && " (default)"}
              </Label>
            </div>
          ))}
        </RadioGroup>
        {limited && (
          <p id={`${id}-limit`} className="mt-2 text-sm text-muted-foreground">
            Make the window bigger to use sizes above {max}%.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
