import { randomUUID } from "node:crypto";
import { prisma } from "../../lib/prisma";
import {
  NotFoundError,
  ConflictError,
  AuthorizationError,
} from "../../utils/errors";
import { fileUploadService } from "../../services/file-upload/upload.service";
import { recordProductionEvent } from "../production-events/production-event.service";
import { ERROR_REASONS } from "../../utils/error-reasons";

/**
 * Mission Stage 5C (D5): the CURRENT sample of a run is the head
 * of its supersession chain — the one row no other row points at
 * through supersededById. Several rows per run are now normal
 * (they are the run's sample history); more than one HEAD is a
 * data-integrity problem, exactly as more than one row used to
 * be. Legacy rows (written before this stage, supersededById
 * null, one per run) resolve as their own head.
 */
export function currentSampleHead(samples: Array<any>): any | null {
  const heads = samples.filter(
    (row) => !samples.some((other) => other.supersededById === row.id),
  );
  if (heads.length > 1)
    throw new ConflictError(
      "Multiple current sample records require investigation",
    );
  return heads[0] ?? null;
}

export class SampleService {
  /**
   * Upload sample photos
   */
  async uploadSamples(
    productionId: string,
    files: Array<{ buffer: Buffer; fileName: string; mimeType: string }>,
    notes: string | undefined,
    actor: { userId: string; role: string },
  ): Promise<any> {
    const observed = await prisma.production.findUnique({
      where: { id: productionId },
      include: { samples: true, purchaseOrder: { include: { order: true } } },
    });
    if (!observed) throw new NotFoundError("Production");
    const previous = currentSampleHead(observed.samples);
    if (actor.role !== "ADMIN") {
      const vendor =
        actor.role === "VENDOR"
          ? await prisma.vendor.findUnique({ where: { userId: actor.userId } })
          : null;
      if (
        !vendor ||
        vendor.id !== observed.vendorId ||
        vendor.id !== observed.purchaseOrder.vendorId
      )
        throw new AuthorizationError(
          "You do not have access to this production",
        );
    }
    if (
      ["quality_review", "completed"].includes(observed.status) ||
      ["cancelled", "shipped", "delivered", "completed"].includes(
        observed.purchaseOrder.order.status,
      )
    )
      throw new ConflictError("Production is closed for sample upload");

    const uploads = await Promise.all(
      files.map((file) =>
        fileUploadService.uploadFile(
          file.buffer,
          file.fileName,
          file.mimeType,
          `samples/${productionId}`,
        ),
      ),
    );
    // New file objects are staged outside the transaction. A conflict may leave
    // unreferenced objects; no old/reviewed file is deleted or overwritten here.
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id=${observed.purchaseOrder.orderId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id=${observed.poId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM productions WHERE id=${productionId} FOR UPDATE`;
      const current = await tx.production.findUniqueOrThrow({
        where: { id: productionId },
        include: { samples: true, purchaseOrder: { include: { order: true } } },
      });
      if (actor.role !== "ADMIN") {
        const vendor =
          actor.role === "VENDOR"
            ? await tx.vendor.findUnique({ where: { userId: actor.userId } })
            : null;
        if (
          !vendor ||
          vendor.id !== current.vendorId ||
          vendor.id !== current.purchaseOrder.vendorId
        )
          throw new AuthorizationError(
            "You do not have access to this production",
          );
      }
      if (current.vendorId !== current.purchaseOrder.vendorId)
        throw new ConflictError(
          "Production vendor differs from purchase order",
        );
      const latest = currentSampleHead(current.samples);
      if (
        latest?.id !== previous?.id ||
        latest?.submissionId !== previous?.submissionId ||
        latest?.status !== previous?.status ||
        current.status !== observed.status
      )
        throw new ConflictError(
          "Sample changed during upload; reload before retrying",
        );
      if (
        ["quality_review", "completed"].includes(current.status) ||
        ["cancelled", "shipped", "delivered", "completed"].includes(
          current.purchaseOrder.order.status,
        )
      )
        throw new ConflictError("Production is closed for sample upload");
      const data = {
        photoUrls: uploads.map((u) => u.fileUrl),
        submissionId: randomUUID(),
        status: "pending" as const,
        notes: notes ?? latest?.notes,
        reviewedAt: null,
        reviewedBy: null,
        revisionNotes: null,
      };
      // Captured before the write: the superseded event must
      // name the submission that was replaced, not the new one.
      const previousSubmissionId = latest?.submissionId ?? null;
      // Stage 5C (D5): the upload NEVER overwrites the prior
      // row. It creates a new row chained to the head it
      // replaces; the replaced row keeps its photos, its review
      // outcome and its audit trail, and stays readable.
      const sample = await tx.sample.create({
        data: { ...data, productionId, supersededById: latest?.id ?? null },
      });
      // D7: sample events, in this transaction. Replacing a
      // prior submission supersedes it (the prior submissionId
      // and row id are named in the event). The upload IS the
      // submission in this codebase — the row is born `pending`,
      // i.e. submitted for review — so both events record the
      // one act, and a refused upload (any throw above) emits
      // none.
      const linkage = {
        orderId: current.purchaseOrder.orderId,
        poId: current.poId,
        productionId,
        sampleId: sample.id,
        vendorId: current.vendorId,
      };
      if (latest) {
        await recordProductionEvent(tx, {
          actor,
          action: "SAMPLE_SUPERSEDED",
          ...linkage,
          details: {
            supersededSubmissionId: previousSubmissionId,
            supersededSampleId: latest.id,
            newSubmissionId: data.submissionId,
          },
        });
      }
      await recordProductionEvent(tx, {
        actor,
        action: "SAMPLE_UPLOADED",
        ...linkage,
        details: {
          submissionId: data.submissionId,
          photoCount: uploads.length,
        },
      });
      await recordProductionEvent(tx, {
        actor,
        action: "SAMPLE_SUBMITTED",
        ...linkage,
        details: { submissionId: data.submissionId },
      });
      if (current.status === "in_progress")
        await tx.production.update({
          where: { id: productionId },
          data: { status: "sample_production" },
        });
      return sample;
    });
  }

  /**
   * Approve sample
   */
  async approveSample(
    sampleId: string,
    reviewedBy: string,
    submissionId: string,
    actor?: { userId: string; role: string },
  ): Promise<any> {
    return this.reviewSample(sampleId, reviewedBy, "approved", submissionId, undefined, actor);
  }

  async rejectSample(
    sampleId: string,
    reviewedBy: string,
    revisionNotes: string,
    submissionId: string,
    actor?: { userId: string; role: string },
  ): Promise<any> {
    return this.reviewSample(
      sampleId,
      reviewedBy,
      "rejected",
      submissionId,
      revisionNotes,
      actor,
    );
  }

  private async reviewSample(
    sampleId: string,
    reviewedBy: string,
    decision: "approved" | "rejected",
    submissionId: string,
    revisionNotes?: string,
    actor?: { userId: string; role: string },
  ) {
    // The only HTTP route to a review is ADMIN-gated; a direct
    // internal caller that omits the actor is recorded under the
    // reviewer id it supplied, with the ADMIN role the route
    // enforces.
    const eventActor = actor ?? { userId: reviewedBy, role: "ADMIN" };
    return prisma.$transaction(async (tx) => {
      const lookup = await tx.sample.findUnique({
        where: { id: sampleId },
        select: {
          production: {
            select: {
              id: true,
              poId: true,
              purchaseOrder: { select: { orderId: true } },
            },
          },
        },
      });
      if (!lookup) throw new NotFoundError("Sample");
      await tx.$queryRaw`SELECT id FROM orders WHERE id=${lookup.production.purchaseOrder.orderId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id=${lookup.production.poId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM productions WHERE id=${lookup.production.id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM samples WHERE id=${sampleId} FOR UPDATE`;
      const sample = await tx.sample.findUniqueOrThrow({
        where: { id: sampleId },
        include: {
          production: {
            include: { purchaseOrder: { include: { order: true } } },
          },
        },
      });
      if (sample.submissionId !== submissionId)
        throw new ConflictError(
          "Sample submission changed; reload before reviewing",
        );
      // Stage 5C (D5): a superseded sample is history. It keeps
      // the review it already had, but it can no longer be
      // reviewed as the current submission — approval never
      // transfers to the newer file, and the newer file never
      // inherits this row's review.
      const successor = await tx.sample.findFirst({
        where: { supersededById: sampleId },
      });
      if (successor)
        throw new ConflictError(
          "This sample was superseded by a newer submission; review the current submission instead",
          ERROR_REASONS.SAMPLE_SUPERSEDED,
        );
      if (sample.status === decision) {
        // Same decision retry observes persisted metadata; it must not resume an old run.
        const { production, ...result } = sample;
        return result;
      }
      if (sample.status !== "pending")
        throw new ConflictError("Sample was already reviewed");
      if (["quality_review", "completed"].includes(sample.production.status))
        throw new ConflictError("Production run is closed for sample review");
      if (
        ["cancelled", "shipped", "delivered", "completed"].includes(
          sample.production.purchaseOrder.order.status,
        )
      )
        throw new ConflictError("Order is closed for sample review");
      // E-1 (E-DEC-01 Option A): approving a sample starts
      // production, so a cancelled/rejected PO refuses approval
      // before any write. Rejecting stays allowed as
      // record-keeping; it never touches the run.
      if (
        decision === "approved" &&
        ["cancelled", "rejected"].includes(
          sample.production.purchaseOrder.status,
        )
      )
        throw new ConflictError(
          "Purchase order is closed for production",
          ERROR_REASONS.PO_CLOSED_FOR_PRODUCTION,
        );
      const updated = await tx.sample.update({
        where: { id: sampleId },
        data: {
          status: decision,
          reviewedBy,
          reviewedAt: new Date(),
          ...(decision === "rejected" ? { revisionNotes } : {}),
        },
      });
      // D7: the review event, in this transaction, only on the
      // actual transition — the same-decision retry above
      // returns before this point and emits nothing. The
      // revision notes text itself is not copied into metadata
      // (summaries only); its presence is recorded.
      const linkage = {
        orderId: sample.production.purchaseOrder.orderId,
        poId: sample.production.poId,
        productionId: sample.productionId,
        sampleId,
        vendorId: sample.production.vendorId,
      };
      await recordProductionEvent(tx, {
        actor: eventActor,
        action: decision === "approved" ? "SAMPLE_APPROVED" : "SAMPLE_REJECTED",
        ...linkage,
        details: {
          submissionId,
          ...(decision === "rejected"
            ? { hasRevisionNotes: Boolean(revisionNotes?.trim()) }
            : {}),
        },
      });
      if (decision === "approved") {
        await tx.production.update({
          where: { id: sample.productionId },
          data: { status: "in_progress" },
        });
        if (sample.production.status === "sample_production") {
          await recordProductionEvent(tx, {
            actor: eventActor,
            action: "PRODUCTION_STATUS_CHANGED",
            ...linkage,
            details: {
              fromStatus: "sample_production",
              toStatus: "in_progress",
              via: "sample_approved",
            },
          });
        }
      }
      return updated;
    });
  }

  /**
   * Get sample by ID
   */
  async getSample(
    sampleId: string,
    actor: { userId: string; role: string },
  ): Promise<any> {
    if (!["ADMIN", "CUSTOMER", "VENDOR"].includes(actor.role))
      throw new NotFoundError("Sample");
    const sample = await prisma.sample.findFirst({
      where: {
        id: sampleId,
        ...(actor.role === "ADMIN"
          ? {}
          : actor.role === "CUSTOMER"
            ? {
                production: {
                  purchaseOrder: {
                    order: { customer: { userId: actor.userId } },
                  },
                },
              }
            : actor.role === "VENDOR"
              ? {
                  production: {
                    vendor: { userId: actor.userId },
                    purchaseOrder: { vendor: { userId: actor.userId } },
                  },
                }
              : { id: sampleId }),
      },
      include: {
        production: {
          include: {
            purchaseOrder: {
              include: {
                order: {
                  include: {
                    design: {
                      include: {
                        files: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!sample) {
      throw new NotFoundError("Sample");
    }

    return sample;
  }
}

export const sampleService = new SampleService();
