import type { codex } from "../../../CodexModule/server/codex";
import type { ChatUsage } from "../../../../../shared/business/usage";

export async function chatUsage(call: typeof codex.call): Promise<ChatUsage> {
  const result = await call("account/rateLimits/read", {}, 6000);
  const limits = result.rateLimitsByLimitId?.codex ?? result.rateLimits;
  const remaining: ChatUsage = [];
  for (const window of [limits?.primary, limits?.secondary]) {
    const used = window?.usedPercent;
    if (!Number.isFinite(used) || used < 0) continue;
    const minutes = window.windowDurationMins;
    remaining.push({
      remaining: Math.max(0, 100 - used),
      minutes: Number.isSafeInteger(minutes) && minutes > 0 ? minutes : null,
    });
  }
  return remaining;
}
