import { isRedisEnabled } from '../lib/redis';
import { logger } from '../utils/logger';

/**
 * One-time background bootstrap. The email, settlement, reminder and marketing
 * modules construct their guarded workers on import. There is no
 * design-export worker.
 */

let bootstrapCompleted = false;

type ClosableWorker = { close: () => Promise<void> };
const startedWorkers: Array<{ name: string; worker: ClosableWorker }> = [];
let stopPromise: Promise<void> | null = null;

export type BackgroundWorkerStatus =
  | 'bootstrap_completed'
  | 'bootstrap_completed_redis_unavailable'
  | 'disabled_redis_unavailable'
  | 'not_started_restart_required';

/**
 * Truthful worker status for /health. startWorkers() runs once at boot, so a
 * Redis recovery later does NOT start workers: that state is reported as
 * restart required. 'bootstrap_completed' means the module-load sequence finished
 * after a ready Redis check. It proves neither processing nor export readiness.
 */
export function getBackgroundWorkerStatus(): BackgroundWorkerStatus {
  const redisReady = isRedisEnabled();
  if (bootstrapCompleted) return redisReady ? 'bootstrap_completed' : 'bootstrap_completed_redis_unavailable';
  return redisReady ? 'not_started_restart_required' : 'disabled_redis_unavailable';
}

export async function startWorkers(): Promise<void> {
  if (!isRedisEnabled()) {
    logger.info('Background workers disabled (Redis not configured)');
    return;
  }

  // These four modules construct guarded workers on import.
  const email = await import('./email-queue/email.worker');
  const settlement = await import('./settlement-queue/settlement.worker');
  const reminder = await import('./reminder-queue/reminder.worker');
  const marketing = await import('./marketing-queue/marketing.worker');
  for (const [name, worker] of [
    ['email', email.emailWorker],
    ['settlement', settlement.settlementWorker],
    ['reminder', reminder.reminderWorker],
    ['marketing', marketing.marketingWorker],
  ] as const) {
    if (worker) startedWorkers.push({ name, worker });
  }

  bootstrapCompleted = true;
  logger.info('Background bootstrap completed: email, settlement, reminder and marketing modules loaded');
}

/**
 * Graceful worker shutdown: ordinary waiting close for every started
 * worker. One worker failing to close never prevents closing the rest.
 * Repeated calls share the first attempt. No force close: an external
 * supervisor timeout owns the hard deadline.
 */
export function stopWorkers(): Promise<void> {
  if (stopPromise) return stopPromise;
  stopPromise = (async () => {
    const results = await Promise.allSettled(
      startedWorkers.map(async ({ name, worker }) => {
        await worker.close();
        logger.info(`Background worker closed: ${name}`);
      }),
    );
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        logger.error(`Background worker failed to close: ${startedWorkers[index].name}`, result.reason);
      }
    });
    startedWorkers.length = 0;
  })();
  return stopPromise;
}
