import { useId } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { setLogoTarget, useLogoTarget } from "@/hooks/use-logo-target";
import { NAV_ITEMS } from "@/lib/nav-items";
import type { PagePath } from "@/types/ui";

export function LogoCard() {
  const id = useId();
  const target = useLogoTarget();

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Zeni logo</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <Label htmlFor={id}>Logo opens</Label>
        <Select value={target} onValueChange={(value) => setLogoTarget(value as PagePath)}>
          <SelectTrigger id={id} className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            {NAV_ITEMS.map(({ to, label }) => (
              <SelectItem key={to} value={to}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardContent>
    </Card>
  );
}
