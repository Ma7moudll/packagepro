import { FastifyRequest, FastifyReply } from 'fastify';
import { sseCorsHeaders } from '../../utils/cors-options';
import { z } from 'zod';
import { authenticate, AuthenticatedRequest } from '../../middleware/auth.middleware';
import { notificationService } from './notifications.service';
import { notificationHub } from './notification-hub';
import { prisma } from '../../lib/prisma';

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const idParamsSchema = z.object({
  id: z.string().min(1),
});

export class NotificationsController {
  async list(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const { limit } = listQuerySchema.parse(request.query);
    const user = (request as AuthenticatedRequest).user;

    const result = await notificationService.listForUser(user.userId, limit);

    return reply.send({
      success: true,
      data: result.data,
      total: result.total,
      unread: result.unread,
    });
  }

  async unreadCount(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const user = (request as AuthenticatedRequest).user;

    const count = await notificationService.unreadCount(user.userId);

    return reply.send({
      success: true,
      data: { count },
    });
  }

  async markAsRead(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const user = (request as AuthenticatedRequest).user;
    const { id } = idParamsSchema.parse(request.params);

    const unread = await notificationService.markAsRead(user.userId, id);

    return reply.send({
      success: true,
      data: { unread },
    });
  }

  async markAllAsRead(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const user = (request as AuthenticatedRequest).user;

    const unread = await notificationService.markAllAsRead(user.userId);

    return reply.send({
      success: true,
      data: { unread },
    });
  }

  async stream(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const user = (request as AuthenticatedRequest).user;

    reply.hijack();
    const raw = reply.raw;

    raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...sseCorsHeaders(request.headers.origin),
    });

    const unread = await notificationService.unreadCount(user.userId);
    raw.write(`event: snapshot\ndata: ${JSON.stringify({ unread })}\n\n`);

    let conn: ReturnType<typeof notificationHub.subscribe> | undefined;
    const heartbeat = setInterval(() => {
      // A deleted user stops receiving: the account is re-read on every heartbeat.
      void prisma.user.findUnique({ where: { id: user.userId }, select: { id: true } }).then((current) => {
        if (!current) {
          clearInterval(heartbeat);
          if (conn) notificationHub.unsubscribe(user.userId, conn);
          if (!raw.writableEnded) raw.end();
          return;
        }
        if (!raw.writableEnded) raw.write(': ping\n\n');
      }).catch(() => undefined);
    }, 25000);
    heartbeat.unref();

    conn = notificationHub.subscribe(user.userId, raw);

    request.raw.on('close', () => {
      clearInterval(heartbeat);
      if (conn) notificationHub.unsubscribe(user.userId, conn);
    });
  }
}

export const notificationsController = new NotificationsController();