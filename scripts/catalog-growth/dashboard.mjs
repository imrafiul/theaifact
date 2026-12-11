// Central admin dashboard data aggregator (JSON only, no production wiring).
import { ageDays } from "./verification-scheduler.mjs";
import { LIMITS } from "./config.mjs";

export function aggregateDashboard({ catalog = [], queue = [], pricing = {}, retries = [], publicationQueue = [], health = {}, now = Date.now() } = {}) {
  const byStatus = {};
  for (const e of queue) byStatus[e.status] = (byStatus[e.status] || 0) + 1;
  return {
    generatedAt: new Date(now).toISOString(),
    publishedTools: catalog.length,
    discovered: byStatus.discovered || 0,
    pendingVerification: byStatus["pending-verification"] || 0,
    verifiedAwaitingPublication: byStatus.verified || 0,
    duplicatesRejected: byStatus.duplicate || 0,
    detectedPricingChanges: (pricing.confirmed || []).length,
    unconfirmedPricingChanges: (pricing.unconfirmed || []).length,
    sourceFailures: (pricing.failures || []).length,
    outdatedRecords: catalog.filter((t) => ageDays(t, now) > LIMITS.outdatedAfterDays).length,
    failedVerifications: retries.length,
    exhaustedRetries: retries.filter((r) => r.exhausted).length,
    missingWebsite: catalog.filter((t) => !t.website).length,
    missingLogo: catalog.filter((t) => !t.logoUrl).length,
    publicationQueue: publicationQueue.length,
    automationHealth: {
      lastDiscoveryRun: health.lastDiscoveryRun || null,
      lastPricingRun: health.lastPricingRun || null,
      lastVerificationRun: health.lastVerificationRun || null,
      status: health.status || "not-run",
    },
  };
}
