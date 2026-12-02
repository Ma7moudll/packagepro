import { FastifyRequest, FastifyReply } from 'fastify';
import { designService } from './design.service';
import { z } from 'zod';
import { authenticate, AuthenticatedRequest } from '../../middleware/auth.middleware';

const createSessionSchema = z.object({
  orderId: z.string().optional(),
  name: z.string().optional(),
  description: z.string().optional(),
});

const saveDesignSchema = z.object({
  sessionId: z.string(),
  designData: z.unknown(),
  files: z
    .array(
      z.object({
        fileType: z.string(),
        fileName: z.string(),
        fileUrl: z.string(),
        fileSize: z.number().optional(),
        mimeType: z.string().optional(),
        metadata: z.unknown().optional(),
      })
    )
    .optional(),
  // M7-E: product identity retained on the Design for traceability
  productId: z.string().optional(),
  variantId: z.string().optional(),
  sku: z.string().optional(),
  designConfig: z.unknown().optional(),
});

const exportDesignSchema = z.object({
  format: z.enum(['png', 'pdf', 'ai', 'eps', 'svg']),
  options: z.object({
    dpi: z.number().optional(),
    colorMode: z.enum(['rgb', 'cmyk']).optional(),
    bleedMargin: z.number().optional(),
    // M8-J: marks a certified dieline delivery (svg) instead of a raster job.
    dieline: z.boolean().optional(),
  }).optional(),
});

const addCommentSchema = z.object({
  elementRef: z.string().optional(),
  commentText: z.string(),
  commentType: z.enum(['general', 'revision_request', 'approval_note']).optional(),
});

const approveDesignSchema = z.object({
  notes: z.string().optional(),
});

const rejectDesignSchema = z.object({
  reason: z.string(),
});

const requestChangesSchema = z.object({
  changes: z.array(z.string()),
});

export class DesignController {
  async createSession(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const body = createSessionSchema.parse(request.body);
    const user = (request as AuthenticatedRequest).user;
    const result = await designService.createSession(body, user.userId);

    return reply.send({
      success: true,
      data: result,
    });
  }

  async getSession(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const sessionId = (request.params as { sessionId: string }).sessionId;
    const user = (request as AuthenticatedRequest).user;
    const session = await designService.getSessionForReader(sessionId, user);

    return reply.send({
      success: true,
      data: session,
    });
  }

  async listDesigns(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const user = (request as AuthenticatedRequest).user;
    const designs = await designService.listDesigns(user.userId);

    return reply.send({
      success: true,
      data: designs,
    });
  }

  async saveDesign(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const body = saveDesignSchema.parse(request.body);
    const user = (request as AuthenticatedRequest).user;
    const design = await designService.saveDesign(body, user.userId);

    return reply.send({
      success: true,
      data: design,
    });
  }

  async getDesign(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const designId = (request.params as { id: string }).id;
    const user = (request as AuthenticatedRequest).user;
    const design = await designService.getDesignForReader(designId, user);

    return reply.send({
      success: true,
      data: design,
    });
  }

  async getDesignFiles(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const designId = (request.params as { id: string }).id;
    const user = (request as AuthenticatedRequest).user;
    const files = await designService.getDesignFilesForReader(designId, user);

    return reply.send({
      success: true,
      data: files,
    });
  }

  async submitDesign(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const user = (request as AuthenticatedRequest).user;
    const designId = (request.params as { id: string }).id;
    
    const design = await designService.submitDesign(designId, user.userId);

    return reply.code(200).send({
      success: true,
      data: design,
    });
  }

  async recallDesign(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const user = (request as AuthenticatedRequest).user;
    const designId = (request.params as { id: string }).id;
    
    const design = await designService.recallDesign(designId, user.userId);

    return reply.code(200).send({
      success: true,
      data: design,
    });
  }

  async exportDesign(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const user = (request as AuthenticatedRequest).user;
    const designId = (request.params as { id: string }).id;
    const body = exportDesignSchema.parse(request.body);
    
    const result = await designService.exportDesign(designId, user, body);

    // M8-J: certified dieline deliveries are synchronous receipts (200); raster
    // formats return an accepted-job (202).
    if (body.format === 'svg') {
      return reply.code(200).send({
        success: true,
        data: result,
      });
    }

    return reply.code(202).send({
      success: true,
      data: result,
    });
  }

  async getDesignForReview(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const designId = (request.params as { id: string }).id;
    
    const user = (request as AuthenticatedRequest).user;
    const design = await designService.getDesignForReviewForReader(designId, user);

    return reply.code(200).send({
      success: true,
      data: design,
    });
  }

  async addComment(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const user = (request as AuthenticatedRequest).user;
    const designId = (request.params as { id: string }).id;
    const body = addCommentSchema.parse(request.body);
    
    const comment = await designService.addCommentForReader(designId, user, body);

    return reply.code(201).send({
      success: true,
      data: comment,
    });
  }

  async approveDesign(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const user = (request as AuthenticatedRequest).user;
    const designId = (request.params as { id: string }).id;
    const body = approveDesignSchema.parse(request.body);
    
    const design = await designService.approveDesignForAdmin(designId, user, body.notes);

    return reply.code(200).send({
      success: true,
      data: design,
    });
  }

  async rejectDesign(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const user = (request as AuthenticatedRequest).user;
    const designId = (request.params as { id: string }).id;
    const body = rejectDesignSchema.parse(request.body);
    
    const design = await designService.rejectDesignForAdmin(designId, user, body.reason);

    return reply.code(200).send({
      success: true,
      data: design,
    });
  }

  async requestChanges(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const user = (request as AuthenticatedRequest).user;
    const designId = (request.params as { id: string }).id;
    const body = requestChangesSchema.parse(request.body);
    
    const result = await designService.requestChangesForReader(designId, user, body.changes);

    return reply.code(200).send({
      success: true,
      data: result,
    });
  }
}

export const designController = new DesignController();
