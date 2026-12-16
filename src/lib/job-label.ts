import type { RunningJob } from "@/types/bindings/RunningJob";

export function runningJobLabel({ kind, label }: RunningJob) {
  if (kind === "build") return `${label.replace(/^Build /, "Building ")}…`;
  if (kind === "download") return `${label.replace(/^Download /, "Downloading ")}…`;
  if (kind === "transferScan") return "Scanning for transfers…";
  if (kind === "receiptRead") return "Reading a receipt…";
  return "Categorizing…";
}

export function finishedJobName({ kind, label }: Pick<RunningJob, "kind" | "label">) {
  if (kind === "build") return label.replace(/^Build /, "The build of ");
  if (kind === "download") return label.replace(/^Download /, "The download of ");
  return "Categorizing";
}
