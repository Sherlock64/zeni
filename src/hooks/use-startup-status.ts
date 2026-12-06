import { useQuery } from "@tanstack/react-query";
import { startupStatus } from "@/lib/commands";
import { STARTUP_STATUS_KEY } from "@/lib/query-keys";

export const useStartupStatus = () =>
  useQuery({ queryKey: STARTUP_STATUS_KEY, queryFn: startupStatus, staleTime: Infinity, refetchOnWindowFocus: false });
