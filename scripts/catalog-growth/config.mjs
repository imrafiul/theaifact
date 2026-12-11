// Phase 3 Stage 03 schedule and safety configuration (local only).
// Automatic production publication stays disabled until separately approved.
export const AUTO_PUBLISH_ENABLED = false;

export const SCHEDULES = {
  discovery: { cron: "06 9 * * *", timezone: "Asia/Dhaka", description: "Daily new-tool discovery" },
  pricingChecks: { cron: "15 10 * * 1,4", timezone: "Asia/Dhaka", description: "Pricing checks twice a week" },
  metadataRecovery: { cron: "30 11 * * 2", timezone: "Asia/Dhaka", description: "Weekly website and logo recovery" },
  verification: { cron: "45 12 * * *", timezone: "Asia/Dhaka", description: "Daily verification of highest priority records" },
};

export const LIMITS = {
  concurrency: 4,
  requestTimeoutMs: 10000,
  maxRetries: 3,
  backoffBaseMs: 30000,
  backoffFactor: 2,
  verificationIntervalDays: 30,
  outdatedAfterDays: 45,
};

export function backoffMs(attempt, limits = LIMITS) {
  return limits.backoffBaseMs * limits.backoffFactor ** Math.max(0, attempt - 1);
}
