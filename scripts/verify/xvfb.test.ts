// @vitest-environment node
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { startXvfb } from "./xvfb.ts";

const fake = (body: string) => {
  const bin = join(mkdtempSync(join(tmpdir(), "zeni-xvfb-")), "Xvfb");
  writeFileSync(bin, `#!/bin/sh\n${body}\n`);
  chmodSync(bin, 0o755);
  return bin;
};
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("startXvfb", () => {
  it("returns the display the server picked and stops it", async () => {
    const xvfb = await startXvfb(fake('echo 42 >&3\nexec sleep 30'));
    expect(xvfb.display).toBe(":42");
    expect(alive(xvfb.pid)).toBe(true);
    await xvfb.stop();
    expect(alive(xvfb.pid)).toBe(false);
  });

  it("fails when the server exits without a display", async () => {
    await expect(startXvfb(fake("exit 1"))).rejects.toThrow("Xvfb exited before reporting a display");
  });

  it("fails when the binary is missing", async () => {
    await expect(startXvfb("/nonexistent/Xvfb")).rejects.toThrow();
  });
});
