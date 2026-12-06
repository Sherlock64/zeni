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

export const updateRequest = ({ id, name, enabled, staleExempt, defaultCategoryId }: Nickname) =>
  updateNickname({ id, name, enabled, staleExempt, defaultCategoryId: defaultCategoryId ?? undefined });

export function useNicknamesPage() {
  const queryClient = useQueryClient();
  const refresh = useRefreshNicknames();
  const nicknames = useQuery(nicknamesQuery);
  const [retriedError, setRetriedError] = useState<CommandError | null>(null);
  const listError = nicknames.error ?? retriedError;
  const [onlyStale, setOnlyStale] = useState(false);
  const shown = (onlyStale ? nicknames.data?.filter((nickname) => nickname.stale) : nicknames.data) ?? [];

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
