import { spawn } from "node:child_process";
import type { Readable } from "node:stream";
import type { Xvfb } from "../../src/types/verify.ts";

export const startXvfb = (bin = "Xvfb"): Promise<Xvfb> =>
  new Promise((resolve, reject) => {
    const child = spawn(bin, ["-displayfd", "3", "-screen", "0", "1920x1080x24", "-nolisten", "tcp"], {
      stdio: ["ignore", "ignore", "inherit", "pipe"],
    });
    const exited = new Promise<void>((done) => child.once("exit", () => done()));
    const stop = async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await exited;
    };
    let out = "";
    (child.stdio[3] as Readable).on("data", (chunk) => {
      out += chunk;
      const n = out.match(/^(\d+)\n/)?.[1];
      if (n) resolve({ display: `:${n}`, pid: child.pid!, stop });
    });
    child.once("error", reject);
    child.once("exit", () => reject(new Error("Xvfb exited before reporting a display")));
  });
