// Operator-only, bounded, non-identifying alert events. No public metrics route.
export function createSyncMonitor({ logger, now = Date.now, slowWriteMs = 1000, backupGraceMs = 120000 } = {}) {
  let previous = { failedWrites: 0, backup: { failures: 0 } };
  let active = new Set(), slowTicks = 0, previousWrites = 0;
  return health => {
    const current = new Map(), time = now();
    if (!health.backup.enabled) current.set('backup-disabled', 'warning');
    else if (health.hasData && !health.backup.external) { // database backups are the operator's or host's job
      const last = health.backup.lastSuccess && Date.parse(health.backup.lastSuccess);
      if (!last || time - last > health.backup.intervalMs + backupGraceMs) current.set('backup-overdue', 'critical');
    }
    if (health.backup.failures > previous.backup.failures ||
        (active.has('backup-failed') && health.backup.lastSuccess === previous.backup.lastSuccess))
      current.set('backup-failed', 'critical');
    if (health.failedWrites > previous.failedWrites ||
        (active.has('storage-write-failed') && health.writes === previousWrites))
      current.set('storage-write-failed', 'critical');
    if (health.writes > previousWrites) slowTicks = health.lastWriteMs > slowWriteMs ? slowTicks + 1 : 0;
    else slowTicks = 0;
    if (slowTicks >= 2) current.set('storage-write-slow', 'warning');
    // Persistent alerts repeat every minute for collectors; transition clears explicitly.
    for (const [code, severity] of current) logger({ msg: 'sync-alert', code, severity, state: 'firing' });
    for (const code of active) if (!current.has(code)) logger({ msg: 'sync-alert', code, state: 'cleared' });
    active = new Set(current.keys());
    previous = structuredClone(health); previousWrites = health.writes;
  };
}
