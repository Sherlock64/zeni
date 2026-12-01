import { act, screen } from "@testing-library/react";
import { useJobStatus } from "@/hooks/use-job-status";
import { invalidate } from "@/lib/query-keys";
import { backend, renderWithClient } from "@/test-setup";
import type { JobStatus } from "@/types/bindings/JobStatus";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const idle: JobStatus = { running: null, last: null };
const running: JobStatus = { running: { kind: "categorizeNow", label: "Categorize now", done: 3, total: 10 }, last: null };

function Probe() {
  const status = useJobStatus();
  return <p>{status.data ? (status.data.running?.label ?? "idle") : "loading"}</p>;
}

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

test("polls every 500 ms while a job runs and stops once it ends", async () => {
  backend.set("job_status", running);
  renderWithClient(<Probe />);
  await advance(0);
  expect(screen.getByText("Categorize now")).toBeTruthy();

  backend.set("job_status", idle);
  await advance(499);
  expect(screen.getByText("Categorize now")).toBeTruthy();
  // The poll fires at 500 ms; its answer renders a tick later.
  await advance(2);
  expect(screen.getByText("idle")).toBeTruthy();

  // Idle, so it stops polling: a job that starts elsewhere stays unseen.
  backend.set("job_status", running);
  await advance(5000);
  expect(screen.getByText("idle")).toBeTruthy();
});

test("fetches once when idle and again when invalidated", async () => {
  backend.set("job_status", idle);
  const { client } = renderWithClient(<Probe />);
  await advance(0);
  backend.set("job_status", running);
  await advance(5000);
  expect(screen.getByText("idle")).toBeTruthy();

  await act(() => invalidate(client, "job"));
  await advance(0);
  expect(screen.getByText("Categorize now")).toBeTruthy();
});
