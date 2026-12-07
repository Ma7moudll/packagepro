import { FastifyPluginAsync } from 'fastify';
import { productionController } from './production.controller';
import { qaController } from './qa.controller';

export const productionRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post('/production/start/:poId', async (request, reply) => {
    return productionController.startProduction(request, reply);
  });

  fastify.post('/production/:id/progress', async (request, reply) => {
    return productionController.updateProgress(request, reply);
  });

  fastify.get('/production/:id', async (request, reply) => {
    return productionController.getProduction(request, reply);
  });

  // Mission Stage 5C: the QA workflow (inspections, quality
  // decisions, D3 customer approvals, and the completion path).
  fastify.post('/production/:id/qa/inspections', async (request, reply) => {
    return qaController.createInspection(request, reply);
  });

  fastify.post('/production/qa/inspections/:inspectionId/items', async (request, reply) => {
    return qaController.updateItems(request, reply);
  });

  fastify.post('/production/qa/inspections/:inspectionId/submit', async (request, reply) => {
    return qaController.submitInspection(request, reply);
  });

  fastify.post('/production/qa/inspections/:inspectionId/decision', async (request, reply) => {
    return qaController.recordDecision(request, reply);
  });

  fastify.post('/production/qa/decisions/:decisionId/customer-approval', async (request, reply) => {
    return qaController.recordCustomerApproval(request, reply);
  });

  fastify.post('/production/:id/qa/complete', async (request, reply) => {
    return qaController.completeQA(request, reply);
  });

  fastify.get('/production/:id/qa', async (request, reply) => {
    return qaController.getQA(request, reply);
  });

};
