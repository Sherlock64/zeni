// A private virtual X server for verify runs: the app, its file picker and xdotool live there,
// so nothing reaches the user's desktop and the compositor never asks to grant input control.
import { spawn } from "node:child_process";
import type { Readable } from "node:stream";

export type Xvfb = { display: string; pid: number; stop: () => Promise<void> };

export const startXvfb = (bin = "Xvfb"): Promise<Xvfb> =>
  new Promise((resolve, reject) => {
    // -displayfd: Xvfb picks a free display and writes its number to fd 3 once it accepts clients.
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
