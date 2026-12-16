import { useId } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InfoHint } from "@/components/info-hint";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { PRIMARY_COLORS, setPrimaryColor, usePrimaryColor } from "@/hooks/use-primary-color";

export function PrimaryColorCard() {
  const id = useId();
  const color = usePrimaryColor();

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
          value={color}
          onValueChange={setPrimaryColor}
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
        </RadioGroup>
      </CardContent>
    </Card>
  );
}
