import { FastifyPluginAsync } from 'fastify';
import { fileUploadService } from '../../services/file-upload/upload.service';
import { jwtService } from '../auth/services/jwt.service';
import { resolveCurrentUser } from '../../middleware/current-user';
import { canReadFileKey, signFileUrl, verifySignedFile, isWellFormedKey, FileActor } from './file-access';

// Current user from the DB (role and existence), never from the token claim.
async function actorFromBearer(header: string | undefined): Promise<FileActor | null> {
  if (!header || !header.startsWith('Bearer ')) return null;
  try {
    const payload = jwtService.verifyAccessToken(header.substring(7));
    const user = await resolveCurrentUser(payload);
    return { userId: user.userId, role: user.role };
  } catch {
    return null;
  }
}

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
};

/**
 * Serves files uploaded in local-storage mode (S3 not configured).
 * URLs look like /api/files/samples/<productionId>/<uuid>.jpg and are
 * produced by fileUploadService.uploadFile.
 */
export const fileRoutes: FastifyPluginAsync = async (fastify) => {
  // Mint a 5 minute signed link for a file the caller may read (for <img>/<a>).
  fastify.post('/files/sign', async (request, reply) => {
    const actor = await actorFromBearer(request.headers.authorization);
    if (!actor) return reply.status(401).send({ success: false, error: 'UNAUTHORIZED' });
    const raw = (request.body as { key?: unknown } | null)?.key;
    const key = typeof raw === 'string' ? raw.replace(/^\/api\/files\//, '') : '';
    if (!key || !(await canReadFileKey(actor, key))) {
      return reply.status(404).send({ success: false, error: 'NOT_FOUND' });
    }
    return reply.send({ success: true, data: signFileUrl(key) });
  });

  fastify.get('/files/*', async (request, reply) => {
    const fileKey = (request.params as { '*': string })['*'];
    if (!fileKey) {
      return reply.status(404).send({ success: false, error: 'NOT_FOUND' });
    }

    const q = request.query as { exp?: string; sig?: string };
    let allowed = false;
    let signedRemaining: number | null = null;
    if (q.sig !== undefined || q.exp !== undefined) {
      allowed = isWellFormedKey(fileKey) && verifySignedFile(fileKey, q.exp, q.sig);
      if (!allowed) return reply.status(401).send({ success: false, error: 'UNAUTHORIZED' });
      signedRemaining = Math.max(0, Number(q.exp) - Math.floor(Date.now() / 1000));
    } else {
      const actor = await actorFromBearer(request.headers.authorization);
      if (!actor) return reply.status(401).send({ success: false, error: 'UNAUTHORIZED' });
      allowed = await canReadFileKey(actor, fileKey);
      // Not allowed looks the same as not found, so keys cannot be probed.
      if (!allowed) return reply.status(404).send({ success: false, error: 'NOT_FOUND' });
    }

    const file = await fileUploadService.readLocalFile(fileKey);
    if (!file) {
      return reply.status(404).send({ success: false, error: 'NOT_FOUND' });
    }

    const extension = file.extension.toLowerCase();
    const mimeType = MIME_BY_EXTENSION[extension];
    if (!mimeType) {
      return reply.status(404).send({ success: false, error: 'NOT_FOUND' });
    }

    reply
      .header('Content-Type', mimeType)
      .header('X-Content-Type-Options', 'nosniff');

    // SEC: SVG can carry active script. Never render user-uploaded SVG inline
    // on our origin — force a download instead (stored-XSS guard).
    if (extension === 'svg') reply.header('Content-Disposition', 'attachment');
    // A cached copy must never outlive the link that fetched it. Bearer reads are always revalidated.
    reply.header('Cache-Control', signedRemaining === null ? 'private, no-cache' : `private, max-age=${signedRemaining}`);

    return reply.send(file.buffer);
  });
};
