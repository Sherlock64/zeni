import { useQuery } from "@tanstack/react-query";
import { tooLarge } from "@/components/build-issues-dialog";
import { buildPreviewQuery, buildsQuery, ollamaSettingsQuery } from "@/lib/queries";

/** The active build's name when it is larger than Ollama's window, else null; asks nothing until `enabled`. */
export function useOversizedBuild(enabled: boolean): string | null {
  const builds = useQuery({ ...buildsQuery, enabled });
  const settings = useQuery({ ...ollamaSettingsQuery, enabled });
  const baseModel = settings.data?.baseModel;
  const preview = useQuery({ ...buildPreviewQuery(baseModel), enabled: enabled && Boolean(baseModel) });
  const active = builds.data?.find((build) => build.active);
  return active && tooLarge(active, preview.data, Boolean(settings.data?.allowOverWindow)) ? active.name : null;
}
