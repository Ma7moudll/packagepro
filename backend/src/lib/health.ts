import type { FastifyInstance } from 'fastify';
import prisma from './prisma';
import { getRedisClient, isRedisEnabled } from './redis';
import { getBackgroundWorkerStatus } from '../workers';

/**
 * Liveness vs readiness.
 *
 * `/health` is liveness: the process is up and answering. It never depends
 * on the database, so existing monitors and container healthchecks keep
 * their meaning. `/health/ready` is readiness: it actually queries
 * PostgreSQL and pings Redis, and returns 503 when a dependency fails, so
 * a load balancer / uptime monitor stops treating a database-dead instance
 * as healthy. Error details are never exposed in the response body.
 */
export interface ReadinessDeps {
  checkDatabase: () => Promise<void>;
  checkRedis: () => Promise<'ready' | 'not_configured'>;
  timeoutMs?: number;
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('readiness check timed out')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const defaultReadinessDeps: ReadinessDeps = {
  checkDatabase: async () => {
    await prisma.$queryRaw`SELECT 1`;
  },
  checkRedis: async () => {
    // Redis is required wherever it is configured (production Compose sets
    // REDIS_URL and workers depend on it). A development process without
    // REDIS_URL reports not_configured instead of failing readiness.
    if (!process.env.REDIS_URL || process.env.REDIS_ENABLED === 'false') {
      if (process.env.NODE_ENV === 'production') throw new Error('redis not configured');
      return 'not_configured';
    }
    const client = getRedisClient();
    if (!client || !isRedisEnabled()) throw new Error('redis not ready');
    const pong = await client.ping();
    if (pong !== 'PONG') throw new Error('redis ping failed');
    return 'ready';
  },
};

export function registerHealthRoutes(server: FastifyInstance, deps: ReadinessDeps = defaultReadinessDeps) {
  server.get('/health', async () => ({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    redis: isRedisEnabled() ? 'ready' : 'unavailable',
    backgroundWorkers: getBackgroundWorkerStatus(),
  }));

  server.get('/health/ready', async (_request, reply) => {
    const timeoutMs = deps.timeoutMs ?? 2000;
    const checks: Record<string, string> = {};
    let ready = true;
    try {
      await withTimeout(deps.checkDatabase(), timeoutMs);
      checks.database = 'ok';
    } catch {
      checks.database = 'error';
      ready = false;
    }
    try {
      checks.redis = await withTimeout(deps.checkRedis(), timeoutMs);
    } catch {
      checks.redis = 'error';
      ready = false;
    }
    return reply.code(ready ? 200 : 503).send({
      status: ready ? 'ready' : 'not_ready',
      timestamp: new Date().toISOString(),
      checks,
    });
  });
}
