import { Worker } from 'bullmq';
import { getRedisClient, isRedisEnabled } from '../../lib/redis';
import { logger } from '../../utils/logger';
import { ValidationError, AuthorizationError } from '../../utils/errors';
import { settlementService } from '../../modules/settlements/settlement.service';

/**
 * SEC-03a — the worker shares the ONE processing implementation with the
 * manual admin route. Payout is NOT IMPLEMENTED, so processing currently
 * throws NotImplementedError and the row stays pending (nothing is completed,
 * received or notified).
 *
 * A ValidationError (verification window not ended / not claimable) is an
 * expected skip, not a failure. BullMQ has no retry configuration, so a job
 * runs once; any other failure (including not implemented) leaves the row
 * safely pending.
 */
export async function runSettlementJob(settlementId: string): Promise<void> {
  try {
    // R20-B.7 fail-closed: queue payload identity is never trusted and the
    // worker holds no financial permission. Until jobs bind to a durable
    // operation record, every job is refused by the service authorization
    // check and treated as an expected skip, never retried endlessly.
    await settlementService.processSettlement(settlementId);
  } catch (error) {
    if (error instanceof ValidationError || error instanceof AuthorizationError) {
      logger.info(`Settlement ${settlementId} not claimable — skip`);
      return;
    }
    logger.error(`Settlement job failed for ${settlementId}`, error);
    throw error;
  }
}

const redis = getRedisClient();

// Only create worker if Redis is enabled
export const settlementWorker = redis && isRedisEnabled() ? new Worker(
  'settlement-queue',
  async (job) => {
    await runSettlementJob(job.data.settlementId);
  },
  {
    connection: redis,
    concurrency: 3,
  }
) : null;

if (settlementWorker) {
  settlementWorker.on('completed', (job) => {
    logger.info(`Settlement job ${job.id} completed`);
  });

  settlementWorker.on('failed', (job, err) => {
    logger.error(`Settlement job ${job?.id} failed`, err);
  });

  logger.info('Settlement worker started');
} else {
  logger.warn('Settlement worker not started - Redis not available');
}
