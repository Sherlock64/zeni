
export type VerifySize = { width: number; height: number };

export type VerifyTiming = { page: string; size: string; ms: number };

export type VerifyReport = {
  seedRows: number;
  imported: string;
  timings: VerifyTiming[];
  screenshots: string[];
};

export type Xvfb = { display: string; pid: number; stop: () => Promise<void> };
