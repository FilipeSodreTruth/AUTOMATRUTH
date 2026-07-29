import { describe, expect, it } from "vitest";

import {
  TIKTOK_POLICY_VERSION,
  calculateTikTokFees,
  evaluateTikTokPrice,
  findMinimumTikTokPrice
} from "@/lib/tiktok-pricing";

describe("comissao TikTok Shop 2026", () => {
  it.each([
    { priceCents: 3_000, percentBps: 1_000, percentFeeCents: 300, fixedFeeCents: 400, totalFeeCents: 700 },
    { priceCents: 4_999, percentBps: 1_000, percentFeeCents: 500, fixedFeeCents: 400, totalFeeCents: 900 },
    { priceCents: 5_000, percentBps: 600, percentFeeCents: 300, fixedFeeCents: 600, totalFeeCents: 900 },
    { priceCents: 8_000, percentBps: 600, percentFeeCents: 480, fixedFeeCents: 600, totalFeeCents: 1_080 }
  ])(
    "priceCents=$priceCents -> percentBps=$percentBps fixedFeeCents=$fixedFeeCents",
    ({ priceCents, percentBps, percentFeeCents, fixedFeeCents, totalFeeCents }) => {
      expect(calculateTikTokFees({ priceCents })).toEqual({
        percentBps,
        percentFeeCents,
        fixedFeeCents,
        totalFeeCents
      });
    }
  );
});
