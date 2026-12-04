import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { deleteNickname, deleteNicknameRule, updateNickname } from "@/lib/commands";
import { nicknamesQuery } from "@/lib/queries";
import { invalidate, NICKNAMES_KEY } from "@/lib/query-keys";
import type { Nickname } from "@/types/bindings/Nickname";
import type { CommandError } from "@/types/command";
import type { NicknameDeleteTarget } from "@/types/ui";

export function useRefreshNicknames() {
  const queryClient = useQueryClient();
  return () => invalidate(queryClient, "nickname");
}

// The whole nickname goes back on every update, so a save never clears its default category by accident.
// The request omits a null default, which clears it.
export const updateRequest = ({ id, name, enabled, staleExempt, defaultCategoryId }: Nickname) =>
  updateNickname({ id, name, enabled, staleExempt, defaultCategoryId: defaultCategoryId ?? undefined });

/** The Nicknames page's data: the list, the stale filter, retry, the flag changes and deletes. */
export function useNicknamesPage() {
  const queryClient = useQueryClient();
  const refresh = useRefreshNicknames();
  const nicknames = useQuery(nicknamesQuery);
  // A refetch clears the query's error while it runs, so keep showing the last one until the retry settles.
  const [retriedError, setRetriedError] = useState<CommandError | null>(null);
  const listError = nicknames.error ?? retriedError;
  const [onlyStale, setOnlyStale] = useState(false);
  const shown = (onlyStale ? nicknames.data?.filter((nickname) => nickname.stale) : nicknames.data) ?? [];

  // Switches and checkboxes change at once and go back if the save fails.
  const toggle = useMutation({
    mutationFn: updateRequest,
    onMutate: async (request) => {
      await queryClient.cancelQueries({ queryKey: NICKNAMES_KEY });
      const previous = queryClient.getQueryData<Nickname[]>(NICKNAMES_KEY);
      queryClient.setQueryData<Nickname[]>(NICKNAMES_KEY, (list) =>
        list?.map((nickname) => (nickname.id === request.id ? { ...nickname, ...request } : nickname)),
      );
      return previous;
    },
    onError: (_error, _request, previous) => queryClient.setQueryData(NICKNAMES_KEY, previous),
    onSettled: refresh,
  });
  // The refresh is awaited, so a caller's onSuccess runs once the list shows the change.
  const remove = useMutation({
    mutationFn: ({ nickname, rule }: NicknameDeleteTarget) =>
      rule ? deleteNicknameRule({ id: rule.id }) : deleteNickname({ id: nickname.id }),
    onSuccess: refresh,
  });

  function setFlag(nickname: Nickname, change: Partial<Pick<Nickname, "enabled" | "staleExempt" | "defaultCategoryId">>) {
    if (toggle.isPending) return;
    toggle.mutate({ ...nickname, ...change });
  }

  async function retry() {
    if (nicknames.isFetching || !nicknames.error) return;
    setRetriedError(nicknames.error);
    const result = await nicknames.refetch();
    setRetriedError(null);
    // The retry button unmounts on success, so move focus to the page heading.
    if (result.isSuccess) document.querySelector<HTMLElement>("main h1")?.focus();
  }

  function statusText() {
    if (listError) return nicknames.isFetching ? "Retrying…" : "";
    if (nicknames.isPending) return "Loading nicknames…";
    if (onlyStale && nicknames.data) return `${shown.length} stale ${shown.length === 1 ? "nickname" : "nicknames"} shown.`;
    return "";
  }

  return { nicknames, listError, onlyStale, setOnlyStale, shown, status: statusText(), retry, toggle, remove, setFlag };
}
