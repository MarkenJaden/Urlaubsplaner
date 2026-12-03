export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { ensureOutlookSyncSchedulerStarted } = await import('@/lib/outlook-sync-scheduler')
    ensureOutlookSyncSchedulerStarted()
  }
}
