import { z } from 'zod';
import { prisma, type DbClient } from '../../lib/prisma';
import { ConflictError, NotFoundError, ValidationError } from '../../utils/errors';
import { AuditAction } from '../../types';
import {
  canTransitionProductStatus,
  derivedIsActive,
  PRODUCT_STATUSES,
  type ProductStatus,
} from '../catalog/product-lifecycle';
import { validatePublish } from '../catalog/product-publish-validation';

/**
 * Admin product CRUD (P0, 2026-12-18).
 *
 * Lifecycle decision (see product-lifecycle.ts): `status` is the sole
 * commercial truth, `catalogPreview` is display-only, and `isActive` is a
 * deprecated derived mirror (`published || catalogPreview`) that this
 * service syncs on every write and NEVER accepts as input.
 *
 * Boundaries:
 * - Admin only: every route reaching this service is behind requireAdmin.
 * - Strict input: unknown or sensitive fields (id, isActive, priceFrom,
 *   createdAt, supplier/cost/margin anything) are rejected, not ignored.
 *   `priceFrom` is a read-only catalog anchor here; real customer pricing
 *   comes only from approved Rate Cards / the pricing engine.
 * - No supplier cost, margin or rate-card data is read or returned: the
 *   product view is the product row plus its subcategory/category only.
 * - Every mutation writes an AuditLog row (PRODUCT_CHANGED) in the same
 *   transaction as the product write.
 */

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const codePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const dimensionValue = z.number().finite().positive().max(100000);
const dimensionsSchema = z
  .object({ length: dimensionValue, width: dimensionValue, height: dimensionValue })
  .strict();
const baseSizeSchema = z
  .object({
    code: z.string().trim().min(1).max(60),
    name: z.string().trim().min(1).max(120),
    length: dimensionValue,
    width: dimensionValue,
    height: dimensionValue,
  })
  .strict();
const jsonObjectSchema = z.record(z.string(), z.unknown()).refine(
  (v) => v !== null && typeof v === 'object' && !Array.isArray(v),
  { message: 'must be a JSON object' },
);
const nullableText = (max: number) => z.string().max(max).nullable();

const productFields = {
  slug: z.string().trim().min(1).max(120).regex(slugPattern, 'slug must be lowercase kebab-case'),
  name: z.string().trim().min(1).max(200),
  subcategoryId: z.string().trim().min(1).max(100),
  // Optional consistency check only: a product's category is derived from
  // its subcategory and is never stored on the product itself.
  categoryId: z.string().trim().min(1).max(100).optional(),
  shortDescription: nullableText(1000).optional(),
  description: nullableText(20000).optional(),
  customisation: z.enum(['custom', 'plain', 'pre_printed']).optional(),
  productType: z.enum(['box', 'bag', 'label']).optional(),
  boxType: z.string().trim().min(1).max(60).regex(codePattern, 'boxType must be lowercase kebab-case').nullable().optional(),
  moq: z.number().int().positive().max(1000000).optional(),
  sizeUnit: z.enum(['cm', 'mm', 'inch']).optional(),
  baseSizes: z.array(baseSizeSchema).max(100).nullable().optional(),
  minDimensions: dimensionsSchema.nullable().optional(),
  maxDimensions: dimensionsSchema.nullable().optional(),
  thumbnail: nullableText(2048).optional(),
  gallery: z.array(z.string().trim().min(1).max(2048)).max(50).optional(),
  ecoFlags: jsonObjectSchema.nullable().optional(),
  filters: jsonObjectSchema.nullable().optional(),
  editorDefaults: jsonObjectSchema.nullable().optional(),
  isBestseller: z.boolean().optional(),
  isNew: z.boolean().optional(),
  status: z.enum(['draft', 'ready_for_review', 'published', 'archived']).optional(),
  catalogPreview: z.boolean().optional(),
};

const createProductSchema = z.object(productFields).strict();
const updateProductSchema = z
  .object({
    ...productFields,
    slug: productFields.slug.optional(),
    name: productFields.name.optional(),
    subcategoryId: productFields.subcategoryId.optional(),
  })
  .strict();

export type AdminProductInput = z.infer<typeof createProductSchema>;

const listQuerySchema = z
  .object({
    page: z.string().regex(/^\d+$/).optional(),
    limit: z.string().regex(/^\d+$/).optional(),
    status: z.enum(['draft', 'ready_for_review', 'published', 'archived']).optional(),
    catalogPreview: z.enum(['true', 'false']).optional(),
    subcategoryId: z.string().trim().min(1).max(100).optional(),
    search: z.string().max(200).optional(),
  })
  .strict();

function parseOrThrow<T>(schema: z.ZodType<T>, body: unknown, what: string): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join('.') || what}: ${i.message}`);
    throw new ValidationError(`Invalid ${what}: ${issues.join('; ')}`, { issues });
  }
  return result.data;
}

const productInclude = {
  subcategory: { include: { category: true } },
} as const;

/**
 * Admin product view: the product row with subcategory/category, priceFrom
 * as a plain number, and isActive recomputed from status/catalogPreview so
 * a legacy row whose stored mirror is stale still reports the truth.
 * No rate-card, supplier-cost or margin field exists in this shape.
 */
export function adminProductView(row: any) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    shortDescription: row.shortDescription ?? null,
    description: row.description ?? null,
    subcategoryId: row.subcategoryId,
    subcategory: row.subcategory
      ? { id: row.subcategory.id, slug: row.subcategory.slug, name: row.subcategory.name }
      : null,
    category: row.subcategory?.category
      ? {
          id: row.subcategory.category.id,
          slug: row.subcategory.category.slug,
          name: row.subcategory.category.name,
        }
      : null,
    customisation: row.customisation,
    productType: row.productType,
    boxType: row.boxType ?? null,
    moq: row.moq,
    sizeUnit: row.sizeUnit,
    baseSizes: row.baseSizes ?? null,
    minDimensions: row.minDimensions ?? null,
    maxDimensions: row.maxDimensions ?? null,
    priceFrom: row.priceFrom !== null && row.priceFrom !== undefined ? Number(row.priceFrom) : null,
    thumbnail: row.thumbnail ?? null,
    gallery: row.gallery ?? [],
    ecoFlags: row.ecoFlags ?? null,
    filters: row.filters ?? null,
    editorDefaults: row.editorDefaults ?? null,
    isBestseller: row.isBestseller ?? false,
    isNew: row.isNew ?? false,
    status: row.status,
    catalogPreview: row.catalogPreview ?? false,
    previewOnly: row.status !== 'published' && (row.catalogPreview ?? false),
    /** @deprecated Derived mirror of status/catalogPreview; read-only. */
    isActive: derivedIsActive({ status: row.status, catalogPreview: row.catalogPreview ?? false }),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function auditProductChange(
  tx: DbClient,
  actorUserId: string,
  productId: string,
  details: Record<string, unknown>,
): Promise<void> {
  await tx.auditLog.create({
    data: {
      userId: actorUserId,
      action: AuditAction.PRODUCT_CHANGED,
      resource: `product:${productId}`,
      details: details as any,
    },
  });
}

async function requireSubcategory(subcategoryId: string, categoryId?: string) {
  const subcategory = await prisma.productSubcategory.findUnique({
    where: { id: subcategoryId },
    include: { category: true },
  });
  if (!subcategory) throw new ValidationError(`subcategoryId does not exist: ${subcategoryId}`);
  if (!subcategory.category) {
    throw new ValidationError(`subcategory ${subcategoryId} has no category`);
  }
  if (categoryId !== undefined && categoryId !== subcategory.categoryId) {
    throw new ValidationError(
      `categoryId ${categoryId} does not match the category of subcategory ${subcategoryId}`,
    );
  }
  return subcategory;
}

async function requireSlugFree(slug: string, excludeProductId?: string): Promise<void> {
  const existing = await prisma.product.findUnique({ where: { slug } });
  if (existing && existing.id !== excludeProductId) {
    throw new ConflictError(`slug already in use: ${slug}`);
  }
}

/**
 * Product has no direct material column. The only material references an
 * admin can set here live in editorDefaults (`material` / `defaultMaterial`,
 * the latter being what the pricing engine falls back to); when present
 * they must name an existing, active Material code.
 */
async function validateEditorDefaultMaterials(editorDefaults: unknown): Promise<void> {
  if (!editorDefaults || typeof editorDefaults !== 'object') return;
  const defaults = editorDefaults as Record<string, unknown>;
  for (const key of ['material', 'defaultMaterial']) {
    const code = defaults[key];
    if (code === undefined || code === null) continue;
    if (typeof code !== 'string' || code.trim().length === 0) {
      throw new ValidationError(`editorDefaults.${key} must be a material code string`);
    }
    const material = await prisma.material.findUnique({ where: { code } });
    if (!material) {
      throw new ValidationError(`editorDefaults.${key} is not a known material code: ${code}`);
    }
    if (!material.isActive) {
      throw new ValidationError(`editorDefaults.${key} material is inactive: ${code}`);
    }
  }
  const candidates = defaults.candidateMaterials;
  if (candidates !== undefined) {
    if (!Array.isArray(candidates) || candidates.some((c) => typeof c !== 'string' || !c.trim())) {
      throw new ValidationError('editorDefaults.candidateMaterials must be an array of material code strings');
    }
  }
}

function validateDimensionRange(
  minDimensions: { length: number; width: number; height: number } | null | undefined,
  maxDimensions: { length: number; width: number; height: number } | null | undefined,
): void {
  if (!minDimensions || !maxDimensions) return;
  for (const axis of ['length', 'width', 'height'] as const) {
    if (minDimensions[axis] > maxDimensions[axis]) {
      throw new ValidationError(`minDimensions.${axis} must not exceed maxDimensions.${axis}`);
    }
  }
}

function assertPublishable(candidate: {
  name: string;
  subcategoryId: string;
  moq: number;
  customisation: string;
  minDimensions: unknown;
  maxDimensions: unknown;
}): void {
  const result = validatePublish({
    name: candidate.name,
    subcategoryId: candidate.subcategoryId,
    moq: candidate.moq,
    customisable: candidate.customisation === 'custom',
    minDimensions: candidate.minDimensions as any,
    maxDimensions: candidate.maxDimensions as any,
  });
  if (!result.ok) {
    throw new ValidationError(`Product is not publishable: ${result.errors.join(', ')}`, {
      errors: result.errors,
    });
  }
}

/** Strip the validation-only categoryId and undefined values before writing. */
function writableData(input: Record<string, unknown>): Record<string, unknown> {
  const { categoryId: _categoryId, ...rest } = input;
  return Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
}

export async function listAdminProducts(rawQuery: unknown) {
  const query = parseOrThrow(listQuerySchema, rawQuery, 'product list query');
  const page = query.page ? Number(query.page) : 1;
  const limit = query.limit ? Number(query.limit) : 20;
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw new ValidationError('page must be >= 1 and limit between 1 and 100');
  }
  const where: Record<string, unknown> = {};
  if (query.status) where.status = query.status;
  if (query.catalogPreview !== undefined) where.catalogPreview = query.catalogPreview === 'true';
  if (query.subcategoryId) where.subcategoryId = query.subcategoryId;
  const search = query.search?.trim();
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { slug: { contains: search, mode: 'insensitive' } },
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.product.findMany({
      where: where as any,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: productInclude,
    }),
    prisma.product.count({ where: where as any }),
  ]);
  return {
    data: rows.map(adminProductView),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function getAdminProduct(id: string) {
  const row = await prisma.product.findUnique({ where: { id }, include: productInclude });
  if (!row) throw new NotFoundError('Product');
  return adminProductView(row);
}

export async function createAdminProduct(actorUserId: string, rawBody: unknown) {
  const input = parseOrThrow(createProductSchema, rawBody, 'product');
  await requireSubcategory(input.subcategoryId, input.categoryId);
  await requireSlugFree(input.slug);
  await validateEditorDefaultMaterials(input.editorDefaults);
  validateDimensionRange(input.minDimensions, input.maxDimensions);

  const status: ProductStatus = input.status ?? 'draft';
  const catalogPreview = input.catalogPreview ?? false;
  const candidate = {
    name: input.name,
    subcategoryId: input.subcategoryId,
    moq: input.moq ?? 30,
    customisation: input.customisation ?? 'custom',
    minDimensions: input.minDimensions ?? null,
    maxDimensions: input.maxDimensions ?? null,
  };
  if (status === 'published') assertPublishable(candidate);

  const data = {
    ...writableData(input as Record<string, unknown>),
    status,
    catalogPreview,
    isActive: derivedIsActive({ status, catalogPreview }),
  };
  let created: any;
  await prisma.$transaction(async (tx) => {
    created = await tx.product.create({ data: data as any, include: productInclude });
    await auditProductChange(tx, actorUserId, created.id, {
      operation: 'create',
      slug: created.slug,
      status,
      catalogPreview,
    });
  });
  return adminProductView(created);
}

export async function updateAdminProduct(actorUserId: string, id: string, rawBody: unknown) {
  const input = parseOrThrow(updateProductSchema, rawBody, 'product update');
  if (Object.keys(input).length === 0) {
    throw new ValidationError('No updatable fields provided');
  }
  const existing = await prisma.product.findUnique({ where: { id }, include: productInclude });
  if (!existing) throw new NotFoundError('Product');

  const merged = {
    name: input.name ?? existing.name,
    subcategoryId: input.subcategoryId ?? existing.subcategoryId,
    moq: input.moq ?? existing.moq,
    customisation: input.customisation ?? existing.customisation,
    minDimensions: input.minDimensions !== undefined ? input.minDimensions : existing.minDimensions,
    maxDimensions: input.maxDimensions !== undefined ? input.maxDimensions : existing.maxDimensions,
    status: (input.status ?? existing.status) as ProductStatus,
    catalogPreview: input.catalogPreview ?? existing.catalogPreview,
  };

  if (input.subcategoryId !== undefined || input.categoryId !== undefined) {
    await requireSubcategory(merged.subcategoryId, input.categoryId);
  }
  if (input.slug !== undefined && input.slug !== existing.slug) {
    await requireSlugFree(input.slug, id);
  }
  if (input.editorDefaults !== undefined) {
    await validateEditorDefaultMaterials(input.editorDefaults);
  }
  validateDimensionRange(merged.minDimensions as any, merged.maxDimensions as any);

  if (input.status !== undefined && !canTransitionProductStatus(existing.status as ProductStatus, merged.status)) {
    throw new ValidationError(
      `Invalid status transition: ${existing.status} -> ${merged.status} (allowed from ${existing.status}: ${
        PRODUCT_STATUSES.filter((s) => canTransitionProductStatus(existing.status as ProductStatus, s)).join(', ')
      })`,
    );
  }
  // Publishing through PATCH is held to exactly the publish endpoint's bar.
  if (merged.status === 'published' && existing.status !== 'published') {
    assertPublishable(merged);
  }

  const data = {
    ...writableData(input as Record<string, unknown>),
    status: merged.status,
    catalogPreview: merged.catalogPreview,
    isActive: derivedIsActive(merged),
  };
  let updated: any;
  await prisma.$transaction(async (tx) => {
    updated = await tx.product.update({ where: { id }, data: data as any, include: productInclude });
    await auditProductChange(tx, actorUserId, id, {
      operation: 'update',
      changedFields: Object.keys(input),
      old: { status: existing.status, catalogPreview: existing.catalogPreview },
      new: { status: merged.status, catalogPreview: merged.catalogPreview },
    });
  });
  return adminProductView(updated);
}

/**
 * Publish: status -> published (publish validation first) and the derived
 * isActive mirror -> true. Returns the legacy { ok, errors } shape so the
 * endpoint keeps its 400-with-errors contract.
 */
export async function publishAdminProduct(
  actorUserId: string,
  id: string,
): Promise<{ ok: true; product: ReturnType<typeof adminProductView> } | { ok: false; errors: string[] }> {
  const product = await prisma.product.findUnique({ where: { id }, include: productInclude });
  if (!product) throw new NotFoundError('Product');
  if (!canTransitionProductStatus(product.status as ProductStatus, 'published')) {
    return { ok: false, errors: [`invalid_status_transition:${product.status}->published`] };
  }
  const result = validatePublish({
    name: product.name,
    subcategoryId: product.subcategoryId,
    moq: product.moq,
    customisable: product.customisation === 'custom',
    minDimensions: product.minDimensions as any,
    maxDimensions: product.maxDimensions as any,
  });
  if (!result.ok) return { ok: false, errors: result.errors };

  let updated: any;
  await prisma.$transaction(async (tx) => {
    updated = await tx.product.update({
      where: { id },
      data: { status: 'published', isActive: true },
      include: productInclude,
    });
    await auditProductChange(tx, actorUserId, id, {
      operation: 'publish',
      old: { status: product.status, catalogPreview: product.catalogPreview },
      new: { status: 'published', catalogPreview: product.catalogPreview },
    });
  });
  return { ok: true, product: adminProductView(updated) };
}

/** Unpublish: status -> draft; isActive re-derives from catalogPreview. */
export async function unpublishAdminProduct(actorUserId: string, id: string) {
  const product = await prisma.product.findUnique({ where: { id }, include: productInclude });
  if (!product) throw new NotFoundError('Product');
  const isActive = derivedIsActive({ status: 'draft', catalogPreview: product.catalogPreview });
  let updated: any;
  await prisma.$transaction(async (tx) => {
    updated = await tx.product.update({
      where: { id },
      data: { status: 'draft', isActive },
      include: productInclude,
    });
    await auditProductChange(tx, actorUserId, id, {
      operation: 'unpublish',
      old: { status: product.status, catalogPreview: product.catalogPreview },
      new: { status: 'draft', catalogPreview: product.catalogPreview },
    });
  });
  return adminProductView(updated);
}
