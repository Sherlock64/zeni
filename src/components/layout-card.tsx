import { useId } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { setInsetPage, useInsetPage } from "@/hooks/use-inset-page";

export function LayoutCard() {
  const id = useId();
  const inset = useInsetPage();

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 id="setting-layout" tabIndex={-1}>
            Layout
          </h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex items-center gap-3">
        <Switch id={id} checked={inset} onCheckedChange={setInsetPage} />
        <Label htmlFor={id}>Inset page</Label>
      </CardContent>
    </Card>
  );
}
