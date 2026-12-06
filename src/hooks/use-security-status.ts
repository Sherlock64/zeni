import { useQuery } from "@tanstack/react-query";
import { securityStatus } from "@/lib/commands";
import { SECURITY_STATUS_KEY } from "@/lib/query-keys";

export const useSecurityStatus = () =>
  useQuery({ queryKey: SECURITY_STATUS_KEY, queryFn: securityStatus, staleTime: Infinity, refetchOnWindowFocus: false });
