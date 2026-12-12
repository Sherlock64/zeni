import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId } from "react";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { InfoHint } from "@/components/info-hint";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { setTransferSettings } from "@/lib/commands";
import { transferSettingsQuery } from "@/lib/queries";
import { TRANSFER_SETTINGS_KEY } from "@/lib/query-keys";

export function TransfersCard() {
  const queryClient = useQueryClient();
  const id = useId();
  const settings = useQuery(transferSettingsQuery);
  const save = useMutation({
    mutationFn: setTransferSettings,
    onSuccess: (saved) => queryClient.setQueryData(TRANSFER_SETTINGS_KEY, saved),
  });

  const checked = save.isPending ? save.variables.autoLink : settings.data?.autoLink;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
<h2 id="setting-transfers" tabIndex={-1}>Transfers</h2>
<InfoHint label="Transfers" id="transfers-explainer">Money moved between your own accounts shows up on both sides. Zeni links the two rows so neither counts as spending.</InfoHint>
</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-3">
        {settings.data && (
          <div className="flex items-center gap-3">
            <Switch
              id={id}
              checked={checked}
              aria-disabled={save.isPending}
              onCheckedChange={(autoLink) => !save.isPending && save.mutate({ autoLink })}
            />
            <Label htmlFor={id}>Link transfers automatically on import</Label>
          </div>
        )}
        {save.isError && <CommandErrorAlert title="Couldn't save the setting" error={save.error} />}
      </CardContent>
    </Card>
  );
}
