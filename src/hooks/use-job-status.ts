import { useQuery } from "@tanstack/react-query";
import { jobStatus } from "@/lib/commands";
import { JOB_STATUS_KEY } from "@/lib/query-keys";

export const useJobStatus = () =>
  useQuery({
    queryKey: JOB_STATUS_KEY,
    queryFn: jobStatus,
    refetchInterval: (query) => (query.state.data?.running ? 500 : false),
    refetchOnWindowFocus: false,
  });
