import { useId } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { setCommandPalette, useCommandPalette } from "@/hooks/use-command-palette";
import { setHoverExpand, useHoverExpand } from "@/hooks/use-hover-expand";
import { setInsetPage, useInsetPage } from "@/hooks/use-inset-page";
import { setSidebarPosition, useSidebarPosition } from "@/hooks/use-sidebar-position";
import type { SidebarPosition } from "@/types/ui";

export function LayoutCard() {
  const id = useId();
  const inset = useInsetPage();
  const position = useSidebarPosition();
  const hover = useHoverExpand();
  const palette = useCommandPalette();

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 id="setting-layout" tabIndex={-1}>
            Layout
          </h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <Switch id={id} checked={inset} onCheckedChange={setInsetPage} />
          <Label htmlFor={id}>Inset page</Label>
        </div>
        <div className="flex items-center gap-3">
          <Switch id={`${id}-hover`} checked={hover} onCheckedChange={setHoverExpand} />
          <Label htmlFor={`${id}-hover`}>Expand on hover</Label>
        </div>
        <div className="flex items-center gap-3">
          <Switch id={`${id}-palette`} checked={palette} onCheckedChange={setCommandPalette} />
          <Label htmlFor={`${id}-palette`}>Command palette</Label>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <span id={`${id}-position`} className="text-sm font-medium">
            Position
          </span>
          <RadioGroup
            aria-labelledby={`${id}-position`}
            value={position}
            onValueChange={(value) => setSidebarPosition(value as SidebarPosition)}
            className="flex gap-x-6"
          >
            {(["left", "right"] as const).map((choice) => (
              <div key={choice} className="flex items-center gap-2">
                <RadioGroupItem id={`${id}-${choice}`} value={choice} className="border-muted-foreground" />
                <Label htmlFor={`${id}-${choice}`} className="font-normal">
                  {choice === "left" ? "Left" : "Right"}
                </Label>
              </div>
            ))}
          </RadioGroup>
        </div>
      </CardContent>
    </Card>
  );
}
