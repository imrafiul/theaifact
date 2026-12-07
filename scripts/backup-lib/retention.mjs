// Retention rules: 7 daily, 4 weekly, 3 monthly backups.
// These are pure functions over backup metadata so they can be tested
// without touching disk. The two hard rules are enforced here and in the
// CLI: never delete the last known good backup, and never remove an older
// backup until its replacement has been verified.
//
// Classification: a backup is "daily" when it is the newest backup of its
// UTC day. Weekly keepers are the newest backup of each ISO week. Monthly
// keepers are the newest backup of each calendar month. A backup kept by
// any rule survives; the rest are prunable, except the newest verified
// backup, which is never prunable.

export const RETENTION = { daily: 7, weekly: 4, monthly: 3 };

export function backupDateKey(backup) {
  // Returns { day, week, month } keys from the backup creation timestamp.
  const d = new Date(backup.created_utc);
  if (Number.isNaN(d.getTime())) throw new Error(`Backup ${backup.backup_id} has an invalid created_utc.`);
  const day = d.toISOString().slice(0, 10);
  const month = d.toISOString().slice(0, 7);
  // ISO week key: YYYY-Www, computed from the UTC date.
  const thursday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayOfWeek = (thursday.getUTCDay() + 6) % 7;
  thursday.setUTCDate(thursday.getUTCDate() - dayOfWeek + 3);
  const firstThursday = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
  const firstDayOfWeek = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayOfWeek + 3);
  const weekNumber = 1 + Math.round((thursday - firstThursday) / (7 * 24 * 60 * 60 * 1000));
  const week = `${thursday.getUTCFullYear()}-W${String(weekNumber).padStart(2, "0")}`;
  return { day, week, month };
}

// backups: array of manifest-like objects, newest first.
// opts.protect: array of backup ids that must never be pruned (Task 06C,
// point 4: the latest complete backup and the latest verified Drive
// backup; Task 08, Stage 1, Correction 5: the ids in the persistent
// protected-recovery-points file, merged in by the caller). Returns
// { keep: string[], prune: string[], reason: { [id]: string } }.
export function planRetention(backups, opts = {}) {
  const sorted = [...backups].sort((a, b) => (a.created_utc < b.created_utc ? 1 : -1));
  const verified = sorted.filter((b) => b.verification_status === "verified");
  const keep = new Set();
  const reason = {};

  // Hard rule 1: the newest verified backup is never prunable.
  if (verified.length > 0) {
    keep.add(verified[0].backup_id);
    reason[verified[0].backup_id] = "newest verified backup (last known good)";
  }

  // Hard rule 2 (Task 06C, point 4): protected backups are never
  // prunable, whatever the 7/4/3 plan says. The caller passes the
  // latest complete backup, the latest verified Drive backup, and the
  // ids from the persistent protected-recovery-points file here.
  for (const id of opts.protect || []) {
    if (sorted.some((b) => b.backup_id === id)) {
      keep.add(id);
      reason[id] = reason[id] || "protected: latest complete or latest verified Drive backup";
    }
  }

  // Daily: newest backup of each of the last 7 distinct days.
  const seenDays = new Set();
  for (const b of sorted) {
    if (seenDays.size >= RETENTION.daily) break;
    const { day } = backupDateKey(b);
    if (!seenDays.has(day)) {
      seenDays.add(day);
      keep.add(b.backup_id);
      reason[b.backup_id] = reason[b.backup_id] || `daily keeper (${day})`;
    }
  }

  // Weekly: newest backup of each of the last 4 distinct ISO weeks.
  const seenWeeks = new Set();
  for (const b of sorted) {
    if (seenWeeks.size >= RETENTION.weekly) break;
    const { week } = backupDateKey(b);
    if (!seenWeeks.has(week)) {
      seenWeeks.add(week);
      keep.add(b.backup_id);
      reason[b.backup_id] = reason[b.backup_id] || `weekly keeper (${week})`;
    }
  }

  // Monthly: newest backup of each of the last 3 distinct months.
  const seenMonths = new Set();
  for (const b of sorted) {
    if (seenMonths.size >= RETENTION.monthly) break;
    const { month } = backupDateKey(b);
    if (!seenMonths.has(month)) {
      seenMonths.add(month);
      keep.add(b.backup_id);
      reason[b.backup_id] = reason[b.backup_id] || `monthly keeper (${month})`;
    }
  }

  const prune = [];
  for (const b of sorted) {
    if (!keep.has(b.backup_id)) {
      // Only verified backups are ever pruned. Failed or unverified
      // backups are left in place for diagnosis and never counted.
      if (b.verification_status === "verified") prune.push(b.backup_id);
    }
  }
  return { keep: [...keep], prune, reason };
}
