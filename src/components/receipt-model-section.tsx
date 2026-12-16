import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId } from "react";
import { CommandErrorAlert } from "@/components/command-error-alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { setReceiptModel } from "@/lib/commands";
import { ollamaSettingsQuery } from "@/lib/queries";
import { invalidate, OLLAMA_SETTINGS_KEY } from "@/lib/query-keys";
import type { ReceiptModelPickerProps, RecommendedListProps } from "@/types/ui";

export const sameModel = (a: string, b: string) => a.replace(/:latest$/, "") === b.replace(/:latest$/, "");
export const formatSize = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;

export function RecommendedList({ models, canDownload, busy, describedBy, onAsk }: RecommendedListProps) {
  return (
    <ul className="flex flex-col divide-y rounded-lg border">
      {models.map((model) => (
        <li key={model.name} className="flex items-center justify-between gap-4 px-4 py-3">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm">{model.name}</span>
              <span className="text-sm text-muted-foreground">{formatSize(model.sizeBytes)}</span>
              {model.installed && <Badge variant="secondary">Installed</Badge>}
            </div>
            <p className="text-sm text-muted-foreground">{model.note}</p>
          </div>
          {canDownload && !model.installed && (
            <Button
              variant="outline"
              size="sm"
              aria-label={`Download ${model.name}`}
              aria-disabled={busy}
              aria-describedby={describedBy}
              onClick={(event) => onAsk(model, event.currentTarget)}
            >
              Download
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function ReceiptModelPicker({ installed }: ReceiptModelPickerProps) {
  const queryClient = useQueryClient();
  const settings = useQuery(ollamaSettingsQuery);
  const pickerId = useId();
  const save = useMutation({
    mutationFn: setReceiptModel,
    onSuccess: (saved) => {
      queryClient.setQueryData(OLLAMA_SETTINGS_KEY, saved);
      invalidate(queryClient, "ollama");
    },
  });
  const current = settings.data?.receiptModel ?? null;
  const picked = current ? (installed.find((model) => sameModel(model.name, current))?.name ?? "") : "";
  return (
    <div className="flex flex-col items-start gap-2">
      <Label htmlFor={pickerId}>Receipt model</Label>
      <div className="flex flex-wrap items-center gap-3">
        <Select value={picked} disabled={installed.length === 0} onValueChange={(name) => !save.isPending && save.mutate({ name })}>
          <SelectTrigger id={pickerId} className="w-64 max-w-full" aria-disabled={save.isPending}>
            <SelectValue placeholder={installed.length ? "Pick a model" : "No models installed"} />
          </SelectTrigger>
          <SelectContent position="popper">
            {installed.map((model) => (
              <SelectItem key={model.name} value={model.name}>
                {model.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p aria-live="polite" className="text-sm text-muted-foreground">
          {save.isPending ? "Saving…" : save.isSuccess ? "Saved." : ""}
        </p>
      </div>
      <p className="text-sm text-muted-foreground">Reads receipts when you use AI fill on an attachment. Needs a model that can see pictures.</p>
      {save.isError && <CommandErrorAlert title="Couldn't save the receipt model" error={save.error} />}
    </div>
  );
}
