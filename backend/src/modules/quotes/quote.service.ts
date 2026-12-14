import { resolveProductIdBySlug } from '../catalog/resolve-product';
import { assertCommerciallyAvailable } from '../catalog/product-lifecycle';
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../lib/prisma';
import { ConflictError, NotFoundError, ValidationError } from '../../utils/errors';
import { ERROR_REASONS } from '../../utils/error-reasons';
import { AuditAction } from '../../types';

/**
 * Batch T211m — roadmap step 2 (T205m §5.3.2): the managed-
 * sourcing quote lifecycle. This service is the ONLY writer of
 * QuoteRequest / Quote rows.
 *
 * The stages it implements (T205m §2.4):
 * - G1 structured capture: a signed-in customer submits a request
 *   carrying the configuration snapshot from the editor/cart
 *   QUOTE_REQUIRED state — product, dimensions, options,
 *   quantity, design/session references. The request carries NO
 *   price: the create input is a strict key allowlist and any
 *   price-shaped key (the caller's own or one smuggled into the
 *   snapshot's top level) is refused by name. No price exists
 *   anywhere until an admin composes one (G6).
 * - G2 persistence + lifecycle: REQUESTED → IN_REVIEW (admin
 *   begin-review) → QUOTED (only as the effect of issuing a
 *   quote — there is no bare status write that reaches QUOTED)
 *   → ACCEPTED | DECLINED (the customer, on the issued quote) |
 *   EXPIRED (validity lapse, persisted on read or on a late
 *   response attempt). SOURCING is part of the status vocabulary
 *   (T205m §3.4); since Mission Stage 3 (roadmap step 3) the
 *   supplier-RFQ service enters it — through THIS table, when an
 *   admin opens an RFQ against the request — and issue still
 *   leaves it (SOURCING → QUOTED above).
 * - G3 the admin review queue: list/read with the full
 *   configuration, the customer identity and internal notes.
 * - G6 margin composition: an admin composes a DRAFT quote from
 *   cost lines entered by hand (supplier response capture is
 *   step 3) plus a margin rate; the totals are computed HERE,
 *   never accepted from any client. Composing again replaces the
 *   existing draft in one audited transaction.
 * - G7 issue + acceptance: issuing requires a future validUntil
 *   (no default validity window is invented — T205m D3 stays an
 *   open decision, so the admin sets it at compose time) and
 *   moves the request to QUOTED. The customer then accepts or
 *   declines.
 * - G8 conversion on acceptance (Mission Stage 2, roadmap
 *   step 4): accepting creates exactly one Order from the quote,
 *   inside the same transaction as the status transition and the
 *   audit rows. The order is created through the Order model
 *   directly — NOT through OrderService.createOrder, which
 *   re-prices every line through the live pricing engine (the
 *   engine refuses these products with QUOTE_REQUIRED and a live
 *   recompute would break the snapshot) and requires a checkout
 *   shipping address the quote flow never collects. The quote is
 *   the price authority: the order's totals are COPIED from the
 *   issued quote, and the full internal snapshot (composition
 *   lines, margin, configuration, terms) is copied into
 *   OrderQuoteSnapshot — a separate table, because order
 *   serialization spreads the order row to its readers and the
 *   composition must never reach a customer payload. No payment
 *   is initiated and no purchase order is created here.
 *
 * - Material authority (Mission Phase B.1, DEC-B1-1): the
 *   composing admin records the quote's material as an exact
 *   Material.code, validated against the Material table at
 *   composition (unknown and inactive codes are refused by
 *   name). The value lives on the Quote row — never derived
 *   from the request's configuration, whose material
 *   vocabulary is the editor's and is not a catalogue code.
 *   Issuance requires a present, valid stored code for every
 *   draft (a legacy draft is completed by re-composition
 *   before it can issue); an issued quote's material is
 *   frozen with the quote, because no path in this service
 *   rewrites an issued row's content. Acceptance copies the
 *   stored code verbatim into the order item's material
 *   column — the column createPO reads for its material
 *   demand. A legacy ISSUED quote (materialCode NULL, only
 *   reachable for quotes issued before B.1) accepts exactly
 *   as before, its item material staying NULL.
 *
 * BOUNDARIES KEPT BY THIS BATCH:
 * - A supplier cost never reaches a customer payload: lineItems,
 *   marginRate, subtotal and marginAmount exist only on the
 *   admin view. The customer projection of a quote carries only
 *   unitPrice / totalPrice / currency / validUntil / status (the
 *   PublicPricingBreakdown discipline, T205m §3.4), and a DRAFT
 *   quote is not projected to the customer at all.
 * - internalNotes is admin-only and never part of the customer
 *   projection.
 * - A customer reads only their own requests: another holder's
 *   request id is "not found", exactly like the price-tier
 *   scoping in vendor-supplier.service.
 * - Every write is transactional with an audit row (the settings
 *   / supplier pattern).
 */

export const QUOTE_REQUEST_STATUSES = [
  'REQUESTED',
  'IN_REVIEW',
  'SOURCING',
  'QUOTED',
  'ACCEPTED',
  'DECLINED',
  'EXPIRED',
] as const;
export type QuoteRequestStatusValue = (typeof QUOTE_REQUEST_STATUSES)[number];

export const QUOTE_STATUSES = ['DRAFT', 'ISSUED', 'ACCEPTED', 'DECLINED', 'EXPIRED'] as const;
export type QuoteStatusValue = (typeof QUOTE_STATUSES)[number];

const MAX_SNAPSHOT_BYTES = 65536;
const PRICE_KEYS = ['price', 'unitPrice', 'totalPrice', 'marginRate', 'margin', 'unitCost', 'cost', 'amount'];

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

export interface QuotePaymentTermsView {
  depositRequired: number;
  depositBasis: string;
  /** The fraction (0,1] when the basis is percent_of_total. */
  depositPercent: number | null;
  currency: string;
  note: string | null;
}

export interface QuoteCustomerView {
  id: string;
  unitPrice: number;
  totalPrice: number;
  currency: string;
  validUntil: string;
  status: string;
  issuedAt: string | null;
  respondedAt: string | null;
  /** Mission Stage 4.1: the issued payment terms, or null when
   *  the quote carries none (every legacy quote). Additive: a
   *  client that predates 4.1 ignores this block. */
  paymentTerms: QuotePaymentTermsView | null;
}

export interface QuoteRequestCustomerView {
  id: string;
  productId: string | null;
  productSlug: string | null;
  designId: string | null;
  sessionId: string | null;
  quantity: number;
  configuration: unknown;
  note: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  quote: QuoteCustomerView | null;
}

export interface QuoteAdminView extends QuoteCustomerView {
  /** The composing admin — the terms' author of record (D7). */
  paymentTermsSetById: string | null;
  /** Mission Phase B.1: the quote's authoritative material (an
   *  exact Material.code), or null when none is recorded (every
   *  legacy quote). Admin-only, like the composition itself: the
   *  customer projection never carries it. */
  materialCode: string | null;
  lineItems: QuoteLineItem[];
  marginRate: number;
  subtotal: number;
  marginAmount: number;
  createdAt: string;
}

export interface QuoteRequestAdminView extends Omit<QuoteRequestCustomerView, 'quote'> {
  userId: string;
  customerId: string | null;
  customerEmail: string | null;
  internalNotes: string | null;
  quotes: QuoteAdminView[];
}

export interface QuoteLineItem {
  label: string;
  quantity: number;
  unitCost: number;
}

// ---------------------------------------------------------------------------
// Small helpers (the vendor-supplier service's shapes)
// ---------------------------------------------------------------------------

const has = (input: Record<string, unknown>, key: string) =>
  Object.prototype.hasOwnProperty.call(input, key);

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function isTwoDp(value: number): boolean {
  return Math.round(value * 100) / 100 === value;
}

function isFourDp(value: number): boolean {
  return Math.round(value * 10000) / 10000 === value;
}

function iso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return new Date(value).toISOString();
}

async function audit(
  tx: DbClient,
  actorUserId: string,
  action: AuditAction,
  resource: string,
  details: { old: unknown; new: unknown },
) {
  await tx.auditLog.create({
    data: {
      userId: actorUserId,
      action,
      resource,
      details: details as any,
      ipAddress: 'unknown',
      userAgent: 'unknown',
      success: true,
    },
  });
}

/** Page/limit parsing mirroring parseAdminListQuery's rules (its
 *  kind union is closed, so the rule is restated here, not forked). */
export function parseQuoteListQuery(query: Record<string, unknown>): {
  page: number;
  limit: number;
  skip: number;
  status?: (typeof QUOTE_REQUEST_STATUSES)[number];
} {
  const integer = (value: unknown, defaultValue: number) => {
    if (value === undefined) return defaultValue;
    if (typeof value !== 'string' || !/^\d+$/.test(value)) {
      throw new ValidationError('page and limit must be positive decimal integers');
    }
    return Number(value);
  };
  const page = integer(query.page, 1);
  const limit = integer(query.limit, 20);
  const skip = (page - 1) * limit;
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    !Number.isSafeInteger(skip) ||
    skip > 2147483647
  ) {
    throw new ValidationError('Invalid page or limit: limit must be 1 to 100 and offset within supported range');
  }
  let status: (typeof QUOTE_REQUEST_STATUSES)[number] | undefined;
  if (query.status !== undefined) {
    if (typeof query.status !== 'string' || !(QUOTE_REQUEST_STATUSES as readonly string[]).includes(query.status)) {
      throw new ValidationError('Unknown list status');
    }
    status = query.status as (typeof QUOTE_REQUEST_STATUSES)[number];
  }
  return { page, limit, skip, status };
}

// ---------------------------------------------------------------------------
// Row → view projections. The customer projection is the ONLY
// path by which quote data leaves this service toward a customer.
// ---------------------------------------------------------------------------

type QuoteRow = {
  id: string;
  quoteRequestId: string;
  lineItems: unknown;
  marginRate: unknown;
  subtotal: unknown;
  marginAmount: unknown;
  unitPrice: unknown;
  totalPrice: unknown;
  currency: string;
  validUntil: Date | string;
  depositRequired?: unknown;
  depositBasis?: string | null;
  depositPercent?: unknown;
  paymentTermsContractVersion?: number | null;
  paymentTermsNote?: string | null;
  paymentTermsSetById?: string | null;
  materialCode?: string | null;
  status: string;
  issuedAt: Date | string | null;
  respondedAt: Date | string | null;
  createdAt: Date | string;
};

type QuoteRequestRow = {
  id: string;
  userId: string;
  customerId: string | null;
  productId: string | null;
  productSlug: string | null;
  designId: string | null;
  sessionId: string | null;
  quantity: number;
  configuration: unknown;
  note: string | null;
  status: string;
  internalNotes: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
};

function quotePaymentTermsView(row: QuoteRow): QuotePaymentTermsView | null {
  if (!row.depositBasis) return null;
  return {
    depositRequired: Number(row.depositRequired),
    depositBasis: row.depositBasis,
    depositPercent:
      row.depositPercent === null || row.depositPercent === undefined ? null : Number(row.depositPercent),
    currency: row.currency,
    note: row.paymentTermsNote ?? null,
  };
}

function quoteCustomerView(row: QuoteRow): QuoteCustomerView {
  return {
    id: row.id,
    unitPrice: Number(row.unitPrice),
    totalPrice: Number(row.totalPrice),
    currency: row.currency,
    validUntil: iso(row.validUntil)!,
    status: row.status,
    issuedAt: iso(row.issuedAt),
    respondedAt: iso(row.respondedAt),
    paymentTerms: quotePaymentTermsView(row),
  };
}

function quoteAdminView(row: QuoteRow): QuoteAdminView {
  return {
    ...quoteCustomerView(row),
    paymentTermsSetById: row.paymentTermsSetById ?? null,
    materialCode: row.materialCode ?? null,
    lineItems: (row.lineItems as QuoteLineItem[]) ?? [],
    marginRate: Number(row.marginRate),
    subtotal: Number(row.subtotal),
    marginAmount: Number(row.marginAmount),
    createdAt: iso(row.createdAt)!,
  };
}

/** The quote a customer may see: the latest non-DRAFT quote, if
 *  any. A draft is admin work-in-progress and is projected as
 *  "no quote yet", never as a price. */
function currentCustomerQuote(quotes: QuoteRow[]): QuoteCustomerView | null {
  const visible = quotes.filter((quote) => quote.status !== 'DRAFT');
  if (visible.length === 0) return null;
  return quoteCustomerView(visible[visible.length - 1]);
}

function requestCustomerView(row: QuoteRequestRow, quotes: QuoteRow[]): QuoteRequestCustomerView {
  return {
    id: row.id,
    productId: row.productId ?? null,
    productSlug: row.productSlug ?? null,
    designId: row.designId ?? null,
    sessionId: row.sessionId ?? null,
    quantity: row.quantity,
    configuration: row.configuration,
    note: row.note ?? null,
    status: row.status,
    createdAt: iso(row.createdAt)!,
    updatedAt: iso(row.updatedAt)!,
    quote: currentCustomerQuote(quotes),
  };
}

function requestAdminView(
  row: QuoteRequestRow,
  quotes: QuoteRow[],
  customerEmail: string | null,
): QuoteRequestAdminView {
  const base = requestCustomerView(row, quotes);
  return {
    ...base,
    userId: row.userId,
    customerId: row.customerId ?? null,
    customerEmail,
    internalNotes: row.internalNotes ?? null,
    quotes: quotes.map(quoteAdminView),
  };
}

async function loadRequest(id: string): Promise<QuoteRequestRow> {
  const row = await prisma.quoteRequest.findUnique({ where: { id } });
  if (!row) throw new NotFoundError('Quote request');
  return row as QuoteRequestRow;
}

async function loadQuotes(requestId: string): Promise<QuoteRow[]> {
  const rows = await prisma.quote.findMany({
    where: { quoteRequestId: requestId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return rows as QuoteRow[];
}

async function loadOwnRequest(userId: string, id: string): Promise<QuoteRequestRow> {
  const row = await loadRequest(id);
  if (row.userId !== userId) throw new NotFoundError('Quote request');
  return row;
}

// ---------------------------------------------------------------------------
// Lifecycle guard. Every status change in this service goes
// through this table; a transition not listed is refused by name.
// ---------------------------------------------------------------------------

const REQUEST_TRANSITIONS: Record<string, readonly string[]> = {
  REQUESTED: ['IN_REVIEW', 'SOURCING'],
  IN_REVIEW: ['QUOTED', 'SOURCING'],
  SOURCING: ['QUOTED'],
  QUOTED: ['ACCEPTED', 'DECLINED', 'EXPIRED'],
  ACCEPTED: [],
  DECLINED: [],
  EXPIRED: [],
};

export function assertRequestTransition(from: string, to: string) {
  const allowed = REQUEST_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    throw new ValidationError(`a quote request in status ${from} cannot move to ${to}`);
  }
}

// ---------------------------------------------------------------------------
// G1 — structured capture (customer)
// ---------------------------------------------------------------------------

export interface CreateQuoteRequestInput {
  productId: string | null;
  productSlug: string | null;
  designId: string | null;
  sessionId: string | null;
  quantity: number;
  configuration: Record<string, unknown>;
  note: string | null;
}

const CREATE_KEYS = ['productId', 'productSlug', 'designId', 'sessionId', 'quantity', 'configuration', 'note'];

export function validateCreateQuoteRequestInput(input: unknown): CreateQuoteRequestInput {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('a quote request body must be an object');
  }
  const raw = input as Record<string, unknown>;
  for (const key of Object.keys(raw)) {
    if (!CREATE_KEYS.includes(key)) {
      throw new ValidationError(
        `field not accepted on a quote request: ${key} — a request carries a configuration, never a price`,
      );
    }
  }
  const refText = (value: unknown, field: string, max: number): string | null => {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || value.length > max) {
      throw new ValidationError(`${field} must be a string of at most ${max} characters`);
    }
    return value;
  };
  const productId = refText(raw.productId, 'productId', 100);
  const productSlug = refText(raw.productSlug, 'productSlug', 200);
  const designId = refText(raw.designId, 'designId', 100);
  const sessionId = refText(raw.sessionId, 'sessionId', 200);
  const note = refText(raw.note, 'note', 2000);

  const quantity = raw.quantity;
  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > 10000000) {
    throw new ValidationError('quantity must be a positive integer');
  }

  const configuration = raw.configuration;
  if (configuration === null || typeof configuration !== 'object' || Array.isArray(configuration)) {
    throw new ValidationError('configuration must be an object — the configuration snapshot being quoted');
  }
  const snapshot = configuration as Record<string, unknown>;
  for (const key of Object.keys(snapshot)) {
    if (PRICE_KEYS.includes(key)) {
      throw new ValidationError(
        `configuration field not accepted: ${key} — a configuration carries specifications, never a price`,
      );
    }
  }
  if (JSON.stringify(snapshot).length > MAX_SNAPSHOT_BYTES) {
    throw new ValidationError(`configuration snapshot exceeds ${MAX_SNAPSHOT_BYTES} bytes`);
  }
  return { productId, productSlug, designId, sessionId, quantity, configuration: snapshot, note };
}

export async function createQuoteRequest(
  userId: string,
  input: unknown,
): Promise<QuoteRequestCustomerView> {
  const data = validateCreateQuoteRequestInput(input);
  if (data.productId !== null || data.productSlug !== null) {
    const product = data.productId !== null
      ? await prisma.product.findUnique({ where: { id: data.productId } })
      : await prisma.product.findUnique({ where: { slug: data.productSlug as string } });
    if (!product) throw new ValidationError(data.productId !== null ? `unknown productId: ${data.productId}` : `unknown product slug: ${data.productSlug}`);
    assertCommerciallyAvailable(product as any);
  }
  if (data.designId !== null) {
    const design = await prisma.design.findUnique({ where: { id: data.designId } });
    // The design must be the caller's own. An owned design is
    // held by its holder alone; an unowned (session) design is
    // held through the editor session this request carries —
    // the cart flow's own reference for session designs.
    // Anything else is "not found", so a design id cannot be
    // probed through requests.
    const designOwner = design ? (design as { ownerId?: string | null }).ownerId ?? null : null;
    const designSession = design ? (design as { sessionId?: string | null }).sessionId ?? null : null;
    const held =
      design !== null &&
      (designOwner !== null
        ? designOwner === userId
        : designSession !== null && designSession === data.sessionId);
    if (!held) throw new NotFoundError('Design');
    const designProductId = (design as { productId?: string | null }).productId ?? null;
    if (designProductId !== null && data.productId === null && data.productSlug === null) {
      const product = await prisma.product.findUnique({ where: { id: designProductId } });
      if (product) assertCommerciallyAvailable(product as any);
    }
  }
  const customer = await prisma.customer.findUnique({ where: { userId } });
  let created: QuoteRequestRow;
  await prisma.$transaction(async (tx) => {
    const row = await tx.quoteRequest.create({
      data: {
        userId,
        customerId: customer ? (customer as { id: string }).id : null,
        productId: data.productId,
        productSlug: data.productSlug,
        designId: data.designId,
        sessionId: data.sessionId,
        quantity: data.quantity,
        configuration: data.configuration as any,
        note: data.note,
        status: 'REQUESTED',
      },
    });
    created = row as QuoteRequestRow;
    await audit(tx, userId, AuditAction.QUOTE_REQUEST_CREATED, `quote-request:${created.id}`, {
      old: null,
      new: { status: 'REQUESTED', quantity: data.quantity, productSlug: data.productSlug },
    });
  });
  return requestCustomerView(created!, []);
}

// ---------------------------------------------------------------------------
// Reads (customer + admin), with lazy expiry of lapsed quotes
// ---------------------------------------------------------------------------

/** If the request is QUOTED and its issued quote's validity has
 *  lapsed, persist the EXPIRED transition (quote + request, one
 *  audit row) and return the fresh rows. Otherwise returns the
 *  rows unchanged. */
async function expireIfLapsed(
  row: QuoteRequestRow,
  quotes: QuoteRow[],
  actorUserId: string,
  now: Date,
  trigger: string,
): Promise<{ row: QuoteRequestRow; quotes: QuoteRow[] }> {
  if (row.status !== 'QUOTED') return { row, quotes };
  const issued = quotes.find((quote) => quote.status === 'ISSUED');
  if (!issued) return { row, quotes };
  if (now.getTime() <= new Date(issued.validUntil).getTime()) return { row, quotes };
  assertRequestTransition(row.status, 'EXPIRED');
  await prisma.$transaction(async (tx) => {
    await tx.quote.update({ where: { id: issued.id }, data: { status: 'EXPIRED' } });
    await tx.quoteRequest.update({ where: { id: row.id }, data: { status: 'EXPIRED' } });
    await audit(tx, actorUserId, AuditAction.QUOTE_EXPIRED, `quote-request:${row.id}`, {
      old: { status: 'QUOTED', quoteStatus: 'ISSUED', validUntil: iso(issued.validUntil) },
      new: { status: 'EXPIRED', quoteStatus: 'EXPIRED', trigger },
    });
  });
  return { row: await loadRequest(row.id), quotes: await loadQuotes(row.id) };
}

export async function listMyQuoteRequests(
  userId: string,
  query: Record<string, unknown>,
  now: Date = new Date(),
): Promise<{ items: QuoteRequestCustomerView[]; total: number; page: number; limit: number }> {
  const { page, limit, skip } = parseQuoteListQuery(query);
  const [rows, total] = await Promise.all([
    prisma.quoteRequest.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take: limit,
    }),
    prisma.quoteRequest.count({ where: { userId } }),
  ]);
  const items: QuoteRequestCustomerView[] = [];
  for (const rawRow of rows as QuoteRequestRow[]) {
    const quotes = await loadQuotes(rawRow.id);
    const fresh = await expireIfLapsed(rawRow, quotes, userId, now, 'customer-list');
    items.push(requestCustomerView(fresh.row, fresh.quotes));
  }
  return { items, total, page, limit };
}

export async function getMyQuoteRequest(
  userId: string,
  id: string,
  now: Date = new Date(),
): Promise<QuoteRequestCustomerView> {
  const row = await loadOwnRequest(userId, id);
  const quotes = await loadQuotes(id);
  const fresh = await expireIfLapsed(row, quotes, userId, now, 'customer-read');
  return requestCustomerView(fresh.row, fresh.quotes);
}

export async function listQuoteRequestsAdmin(
  actorUserId: string,
  query: Record<string, unknown>,
  now: Date = new Date(),
): Promise<{ items: QuoteRequestAdminView[]; total: number; page: number; limit: number }> {
  const { page, limit, skip, status } = parseQuoteListQuery(query);
  const where = status ? { status } : {};
  const [rows, total] = await Promise.all([
    prisma.quoteRequest.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take: limit,
    }),
    prisma.quoteRequest.count({ where }),
  ]);
  const items: QuoteRequestAdminView[] = [];
  for (const rawRow of rows as QuoteRequestRow[]) {
    const quotes = await loadQuotes(rawRow.id);
    const fresh = await expireIfLapsed(rawRow, quotes, actorUserId, now, 'admin-list');
    const user = await prisma.user.findUnique({ where: { id: fresh.row.userId } });
    items.push(requestAdminView(fresh.row, fresh.quotes, user ? (user as { email: string }).email : null));
  }
  return { items, total, page, limit };
}

export async function getQuoteRequestAdmin(
  id: string,
  actorUserId: string,
  now: Date = new Date(),
): Promise<QuoteRequestAdminView> {
  const row = await loadRequest(id);
  const quotes = await loadQuotes(id);
  const fresh = await expireIfLapsed(row, quotes, actorUserId, now, 'admin-read');
  const user = await prisma.user.findUnique({ where: { id: fresh.row.userId } });
  return requestAdminView(fresh.row, fresh.quotes, user ? (user as { email: string }).email : null);
}

// ---------------------------------------------------------------------------
// G3 — the review queue's working transitions (admin)
// ---------------------------------------------------------------------------

export async function beginQuoteRequestReview(
  actorUserId: string,
  id: string,
): Promise<QuoteRequestAdminView> {
  const row = await loadRequest(id);
  assertRequestTransition(row.status, 'IN_REVIEW');
  await prisma.$transaction(async (tx) => {
    await tx.quoteRequest.update({ where: { id }, data: { status: 'IN_REVIEW' } });
    await audit(tx, actorUserId, AuditAction.QUOTE_REQUEST_REVIEW_STARTED, `quote-request:${id}`, {
      old: { status: row.status },
      new: { status: 'IN_REVIEW' },
    });
  });
  return getQuoteRequestAdmin(id, actorUserId);
}

export async function updateQuoteRequestNotes(
  actorUserId: string,
  id: string,
  input: { internalNotes?: unknown },
): Promise<QuoteRequestAdminView> {
  if (!has(input as Record<string, unknown>, 'internalNotes')) {
    throw new ValidationError('No internalNotes field provided');
  }
  const value = (input as Record<string, unknown>).internalNotes;
  if (value !== null && (typeof value !== 'string' || value.length > 5000)) {
    throw new ValidationError('internalNotes must be a string of at most 5000 characters, or null');
  }
  const row = await loadRequest(id);
  await prisma.$transaction(async (tx) => {
    await tx.quoteRequest.update({ where: { id }, data: { internalNotes: value as string | null } });
    await audit(tx, actorUserId, AuditAction.QUOTE_REQUEST_NOTES_UPDATED, `quote-request:${id}`, {
      old: { internalNotes: row.internalNotes ?? null },
      new: { internalNotes: value as string | null },
    });
  });
  return getQuoteRequestAdmin(id, actorUserId);
}

// ---------------------------------------------------------------------------
// G6 — margin composition (admin). The cost lines are entered by
// an admin at this step; supplier response capture is step 3.
// ---------------------------------------------------------------------------

export interface ComposeQuoteInput {
  lineItems: QuoteLineItem[];
  marginRate: number;
  validUntil: Date;
  /** Mission Phase B.1: the material the composing admin
   *  records for this quote — an exact Material.code, validated
   *  against the Material table in composeQuote. Null/absent
   *  composes a draft without a recorded material; such a
   *  draft cannot be issued (DEC-B1-1) until it is re-composed
   *  with one. Never derived from the request configuration. */
  materialCode: string | null;
  paymentTerms?: QuotePaymentTermsInput | null;
  /** True when the caller supplied the paymentTerms key at all
   *  (the 4.1 input contract) — persisted on the draft as
   *  paymentTermsContractVersion so the D1 issue gate can tell
   *  a new-contract term-less draft from a legacy one. */
  paymentTermsContract: boolean;
}

/** Mission Stage 4.1 (D3): custom terms are a free-text note PLUS
 *  a numeric money basis — a note on its own is never valid
 *  terms, because the deposit gate must never depend on free
 *  text. `percent` is a percentage in (0, 100] (50 means 50%);
 *  it is stored on the quote as the fraction depositPercent in
 *  (0, 1], the OrderPaymentTerms shape. Full prepayment (D2) is
 *  percent_of_total at 100 — no separate basis literal exists. */
export interface QuotePaymentTermsInput {
  basis: 'percent_of_total' | 'fixed_amount';
  /** Percentage points, (0, 100]; required for percent_of_total. */
  percent?: number;
  /** Major units, > 0 and (checked at composition, where the
   *  total exists) <= the composed total; required for
   *  fixed_amount. */
  fixedAmount?: number;
  note?: string | null;
}

const TERMS_KEYS = ['basis', 'percent', 'fixedAmount', 'note'];

export function validateQuotePaymentTermsInput(raw: unknown): QuotePaymentTermsInput {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ValidationError('paymentTerms must be an object carrying a numeric money basis');
  }
  const terms = raw as Record<string, unknown>;
  for (const key of Object.keys(terms)) {
    if (!TERMS_KEYS.includes(key)) {
      throw new ValidationError(`paymentTerms field not accepted: ${key}`);
    }
  }
  const noteRaw = terms.note;
  let note: string | null = null;
  if (noteRaw !== undefined && noteRaw !== null && noteRaw !== '') {
    if (typeof noteRaw !== 'string' || noteRaw.length > 1000) {
      throw new ValidationError('paymentTerms.note must be a string of at most 1000 characters');
    }
    note = noteRaw;
  }
  if (terms.basis === undefined || terms.basis === null) {
    throw new ValidationError(
      'paymentTerms.basis is required — a note alone is not payment terms: the deposit must rest on a numeric basis (percent_of_total or fixed_amount)',
    );
  }
  if (terms.basis !== 'percent_of_total' && terms.basis !== 'fixed_amount') {
    throw new ValidationError(`unknown paymentTerms.basis: ${String(terms.basis)}`);
  }
  if (terms.basis === 'percent_of_total') {
    if (terms.fixedAmount !== undefined && terms.fixedAmount !== null) {
      throw new ValidationError('paymentTerms.fixedAmount is not accepted with a percent_of_total basis');
    }
    const percent = terms.percent;
    if (typeof percent !== 'number' || !Number.isFinite(percent) || percent <= 0 || percent > 100) {
      throw new ValidationError('paymentTerms.percent must be a number in (0, 100]');
    }
    if (!isFourDp(percent)) {
      throw new ValidationError('paymentTerms.percent may have at most 4 decimal places');
    }
    return { basis: 'percent_of_total', percent, note };
  }
  if (terms.percent !== undefined && terms.percent !== null) {
    throw new ValidationError('paymentTerms.percent is not accepted with a fixed_amount basis');
  }
  const fixedAmount = terms.fixedAmount;
  if (typeof fixedAmount !== 'number' || !Number.isFinite(fixedAmount) || fixedAmount <= 0) {
    throw new ValidationError('paymentTerms.fixedAmount must be a number greater than 0');
  }
  if (!isTwoDp(fixedAmount)) {
    throw new ValidationError('paymentTerms.fixedAmount may have at most 2 decimal places');
  }
  return { basis: 'fixed_amount', fixedAmount, note };
}

/** The deposit for a terms input against the composed total,
 *  computed ONCE here (at composition) in Prisma.Decimal,
 *  rounded half-up to exactly 2dp from the stored total — the
 *  Stage-4 Decimal precedent. The returned amount is stored on
 *  the quote and thereafter only ever COPIED, never recomputed
 *  (not at issue, not at acceptance, not at read time). */
export function computeQuoteDeposit(
  terms: QuotePaymentTermsInput,
  totalPrice: number,
): { depositRequired: Prisma.Decimal; depositPercent: Prisma.Decimal | null } {
  const total = new Prisma.Decimal(String(totalPrice));
  if (terms.basis === 'percent_of_total') {
    const fraction = new Prisma.Decimal(String(terms.percent)).times(new Prisma.Decimal('0.01'));
    const amount = new Prisma.Decimal(total.times(fraction).toFixed(2));
    return { depositRequired: amount, depositPercent: fraction };
  }
  const amount = new Prisma.Decimal(String(terms.fixedAmount));
  if (amount.comparedTo(total) > 0) {
    throw new ValidationError('paymentTerms.fixedAmount cannot exceed the composed quote total');
  }
  return { depositRequired: new Prisma.Decimal(amount.toFixed(2)), depositPercent: null };
}

export function validateComposeQuoteInput(input: unknown): ComposeQuoteInput {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('a quote composition body must be an object');
  }
  const raw = input as Record<string, unknown>;
  for (const key of Object.keys(raw)) {
    if (!['lineItems', 'marginRate', 'validUntil', 'paymentTerms', 'materialCode'].includes(key)) {
      throw new ValidationError(`field not accepted on a quote composition: ${key}`);
    }
  }
  if (!Array.isArray(raw.lineItems) || raw.lineItems.length < 1 || raw.lineItems.length > 50) {
    throw new ValidationError('lineItems must be an array of 1 to 50 cost lines');
  }
  const lineItems = raw.lineItems.map((entry, index) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new ValidationError(`lineItems[${index}] must be an object`);
    }
    const line = entry as Record<string, unknown>;
    for (const key of Object.keys(line)) {
      if (!['label', 'quantity', 'unitCost'].includes(key)) {
        throw new ValidationError(`lineItems[${index}] field not accepted: ${key}`);
      }
    }
    if (typeof line.label !== 'string' || line.label.trim().length === 0 || line.label.length > 200) {
      throw new ValidationError(`lineItems[${index}].label must be a non-empty string of at most 200 characters`);
    }
    if (typeof line.quantity !== 'number' || !Number.isInteger(line.quantity) || line.quantity < 1) {
      throw new ValidationError(`lineItems[${index}].quantity must be a positive integer`);
    }
    if (typeof line.unitCost !== 'number' || !Number.isFinite(line.unitCost) || line.unitCost < 0) {
      throw new ValidationError(`lineItems[${index}].unitCost must be a number (EGP, 0 or more)`);
    }
    if (!isTwoDp(line.unitCost)) {
      throw new ValidationError(`lineItems[${index}].unitCost may have at most 2 decimal places`);
    }
    return { label: line.label, quantity: line.quantity, unitCost: line.unitCost };
  });
  const marginRate = raw.marginRate;
  if (typeof marginRate !== 'number' || !Number.isFinite(marginRate) || marginRate < 0 || marginRate >= 100) {
    throw new ValidationError('marginRate must be a number (a fraction, 0 or more)');
  }
  if (!isFourDp(marginRate)) {
    throw new ValidationError('marginRate may have at most 4 decimal places');
  }
  if (raw.validUntil === undefined || raw.validUntil === null || raw.validUntil === '') {
    throw new ValidationError('validUntil is required — the quote validity is set explicitly, never defaulted');
  }
  const validUntil = raw.validUntil instanceof Date ? raw.validUntil : new Date(raw.validUntil as string);
  if (Number.isNaN(validUntil.getTime())) {
    throw new ValidationError('validUntil must be a valid date');
  }
  const paymentTerms =
    raw.paymentTerms === undefined || raw.paymentTerms === null
      ? null
      : validateQuotePaymentTermsInput(raw.paymentTerms);
  // Phase B.1: shape only — the code is stored verbatim (codes
  // are exact; no trimming or case folding, so a padded or
  // re-cased value fails the catalogue lookup as unknown rather
  // than being silently corrected). Whether the code EXISTS
  // and is active is a database fact, checked in composeQuote
  // against the Material table (the supplier-RFQ pattern).
  let materialCode: string | null = null;
  if (raw.materialCode !== undefined && raw.materialCode !== null) {
    if (
      typeof raw.materialCode !== 'string' ||
      raw.materialCode.trim().length === 0 ||
      raw.materialCode.length > 100
    ) {
      throw new ValidationError('materialCode must be a non-empty string of at most 100 characters');
    }
    materialCode = raw.materialCode;
  }
  return { lineItems, marginRate, validUntil, paymentTerms, paymentTermsContract: has(raw, 'paymentTerms'), materialCode };
}

/** The composition arithmetic — the single place a managed-
 *  sourcing price is computed. totalPrice is authoritative;
 *  unitPrice is derived from it over the requested quantity. */
export function composeQuoteTotals(
  lineItems: QuoteLineItem[],
  marginRate: number,
  requestQuantity: number,
): { subtotal: number; marginAmount: number; totalPrice: number; unitPrice: number } {
  const subtotal = round2(
    lineItems.reduce((sum, line) => sum + round2(line.quantity * line.unitCost), 0),
  );
  const marginAmount = round2(subtotal * marginRate);
  const totalPrice = round2(subtotal + marginAmount);
  const unitPrice = round2(totalPrice / requestQuantity);
  return { subtotal, marginAmount, totalPrice, unitPrice };
}

export async function composeQuote(
  actorUserId: string,
  requestId: string,
  input: unknown,
): Promise<QuoteAdminView> {
  const data = validateComposeQuoteInput(input);
  const row = await loadRequest(requestId);
  // Mission Stage 3: SOURCING composes too — it is the state a
  // request sits in while its RFQ runs, and composition is the
  // admin's act when sourcing lands. Without this, a request
  // that entered SOURCING could never be quoted (issue only
  // leaves SOURCING → QUOTED, and there is no road back to
  // IN_REVIEW in the transition table).
  if (row.status !== 'IN_REVIEW' && row.status !== 'SOURCING') {
    throw new ValidationError(
      `a quote can only be composed on a request in review or sourcing (status is ${row.status}) — take the request into review first`,
    );
  }
  // Mission Phase B.1: a supplied material code must be a real,
  // active catalogue material — the existence check the
  // supplier-RFQ writer performs, plus the active flag the
  // Material model carries (the pricing catalogue treats an
  // inactive material as unavailable; a quote must not be
  // authored on one). The check runs before any write: an
  // unknown or inactive code refuses the WHOLE composition,
  // and an existing draft survives untouched.
  if (data.materialCode !== null) {
    const material = await prisma.material.findUnique({ where: { code: data.materialCode } });
    if (!material) {
      throw new ValidationError(
        `QUOTE_MATERIAL_UNKNOWN: unknown materialCode: ${data.materialCode} — the material must be an exact code from the material catalogue`,
        undefined,
        ERROR_REASONS.QUOTE_MATERIAL_UNKNOWN,
      );
    }
    if (!material.isActive) {
      throw new ValidationError(
        `QUOTE_MATERIAL_INACTIVE: material ${data.materialCode} is not active in the catalogue — choose an active material`,
        undefined,
        ERROR_REASONS.QUOTE_MATERIAL_INACTIVE,
      );
    }
  }
  const totals = composeQuoteTotals(data.lineItems, data.marginRate, row.quantity);
  // Mission Stage 4.1: the deposit is computed ONCE, here, from
  // the composed (stored) total — see computeQuoteDeposit.
  const deposit = data.paymentTerms ? computeQuoteDeposit(data.paymentTerms, totals.totalPrice) : null;
  const existing = await loadQuotes(requestId);
  const replacedDraft = existing.find((quote) => quote.status === 'DRAFT') ?? null;
  let created: QuoteRow;
  await prisma.$transaction(async (tx) => {
    if (replacedDraft) {
      await tx.quote.delete({ where: { id: replacedDraft.id } });
    }
    const quote = await tx.quote.create({
      data: {
        quoteRequestId: requestId,
        lineItems: data.lineItems as any,
        marginRate: data.marginRate,
        subtotal: totals.subtotal,
        marginAmount: totals.marginAmount,
        unitPrice: totals.unitPrice,
        totalPrice: totals.totalPrice,
        currency: 'EGP',
        validUntil: data.validUntil,
        depositRequired: deposit ? deposit.depositRequired : null,
        depositBasis: data.paymentTerms ? data.paymentTerms.basis : null,
        depositPercent: deposit ? deposit.depositPercent : null,
        paymentTermsNote: data.paymentTerms ? (data.paymentTerms.note ?? null) : null,
        paymentTermsSetById: data.paymentTerms ? actorUserId : null,
        paymentTermsContractVersion: data.paymentTermsContract ? 1 : null,
        materialCode: data.materialCode,
        status: 'DRAFT',
      },
    });
    created = quote as QuoteRow;
    await audit(tx, actorUserId, AuditAction.QUOTE_COMPOSED, `quote-request:${requestId}:quote:${created.id}`, {
      old: replacedDraft ? { quoteId: replacedDraft.id, totalPrice: Number(replacedDraft.totalPrice) } : null,
      new: {
        quoteId: created.id,
        subtotal: totals.subtotal,
        marginRate: data.marginRate,
        marginAmount: totals.marginAmount,
        totalPrice: totals.totalPrice,
        unitPrice: totals.unitPrice,
        validUntil: data.validUntil.toISOString(),
        // Phase B.1: the recorded material is part of the
        // composition's audit record (null when the draft
        // carries none yet).
        materialCode: data.materialCode,
        // D7: the composing admin is the terms' author of
        // record, named in this audit row at composition.
        paymentTerms: data.paymentTerms
          ? {
              basis: data.paymentTerms.basis,
              percent: data.paymentTerms.percent ?? null,
              fixedAmount: data.paymentTerms.fixedAmount ?? null,
              depositRequired: deposit ? deposit.depositRequired.toFixed(2) : null,
              depositPercent: deposit && deposit.depositPercent ? deposit.depositPercent.toString() : null,
              note: data.paymentTerms.note ?? null,
              currency: 'EGP',
              setById: actorUserId,
              termsAuthorId: actorUserId,
            }
          : null,
      },
    });
  });
  return quoteAdminView(created!);
}

// ---------------------------------------------------------------------------
// G8 — conversion on acceptance (Mission Stage 2). The snapshot is
// built from the rows as issued, with every nested value copied
// (structuredClone), never referenced: later edits to the quote,
// the request, rate cards or tax settings cannot reach it.
// ---------------------------------------------------------------------------

export interface QuoteAcceptanceOrderRef {
  id: string;
  orderNumber: string;
}

export type RespondToQuoteView = QuoteRequestCustomerView & {
  order?: QuoteAcceptanceOrderRef;
};

/** The order-number shape OrderService.generateOrderNumber uses
 *  (PP-YYYYMMDD-XXXXXXXX); restated here because that generator is
 *  private to the checkout path this conversion does not take. */
function generateQuoteOrderNumber(now: Date): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const random = randomUUID().substring(0, 8).toUpperCase().replace(/-/g, '');
  return `PP-${year}${month}${day}-${random}`;
}

export function buildQuoteOrderSnapshot(
  row: QuoteRequestRow,
  quote: QuoteRow,
  now: Date,
): Record<string, unknown> {
  const lines = ((quote.lineItems as QuoteLineItem[] | null) ?? []).map((line) => ({
    description: line.label,
    quantity: line.quantity,
    unitPrice: line.unitCost,
    lineTotal: round2(line.quantity * line.unitCost),
  }));
  return {
    version: 1,
    source: 'managed_quote',
    quoteId: quote.id,
    quoteRequestId: row.id,
    acceptedAt: now.toISOString(),
    configuration: structuredClone(row.configuration),
    quantity: row.quantity,
    // Mission Phase B.1: the approved material, copied from the
    // issued quote row (the authority) — never from the request
    // configuration riding along above. Null for a legacy quote
    // that recorded none. Additive key: existing snapshot
    // readers (the terms freeze reads paymentTerms only) are
    // unaffected.
    materialCode: quote.materialCode ?? null,
    product: {
      productId: row.productId ?? null,
      productSlug: row.productSlug ?? null,
      designId: row.designId ?? null,
      sessionId: row.sessionId ?? null,
    },
    lines,
    figures: {
      costSubtotal: Number(quote.subtotal),
      marginRate: Number(quote.marginRate),
      marginAmount: Number(quote.marginAmount),
      unitPrice: Number(quote.unitPrice),
      totalPrice: Number(quote.totalPrice),
    },
    // The composed quote carries no separate tax or shipping
    // component: no tax rate was applied at composition time and
    // no shipping charge was quoted. The snapshot records that
    // basis explicitly rather than inventing a rate.
    tax: { amount: 0, basis: 'not_itemised_in_quote' },
    shipping: { amount: 0, basis: 'not_quoted' },
    total: Number(quote.totalPrice),
    currency: quote.currency,
    terms: {
      issuedAt: iso(quote.issuedAt),
      validUntil: iso(quote.validUntil),
      respondedAt: now.toISOString(),
    },
    // Mission Stage 4.1: the payment terms the customer
    // accepted, copied verbatim from the issued quote (the
    // stored deposit amount — never recomputed). null for a
    // legacy quote that carried none. This key is also the
    // marker the order-side agreement freeze reads: a non-null
    // paymentTerms here means the order's terms were agreed
    // with the customer at acceptance and are frozen
    // permanently (D5 as modified).
    paymentTerms: quote.depositBasis
      ? {
          depositRequired: quote.depositRequired != null ? Number(quote.depositRequired) : null,
          depositBasis: quote.depositBasis,
          depositPercent:
            quote.depositPercent === null || quote.depositPercent === undefined
              ? null
              : Number(quote.depositPercent),
          currency: quote.currency,
          note: quote.paymentTermsNote ?? null,
          setById: quote.paymentTermsSetById ?? null,
        }
      : null,
  };
}

/** Verification Closure (Stage 4.1 closure): the issue-time
 *  terms check, evaluated on the STORED quote row — never on
 *  what the caller sent. A draft carries valid payment terms
 *  iff its basis is a known money basis, its stored deposit is
 *  a positive amount of at most the quote total at exactly
 *  2dp, and the amount is CONSISTENT with the basis: for
 *  percent_of_total the fraction lies in (0, 1] and the stored
 *  amount equals total × fraction rounded half-up to 2dp (the
 *  one-time computation composeQuote performed); for
 *  fixed_amount no fraction may be present. Anything else —
 *  missing, unknown, or internally inconsistent terms — is
 *  not issuable, whoever composed the draft and whatever
 *  contract marker it carries. */
export function hasValidStoredQuotePaymentTerms(quote: QuoteRow): boolean {
  try {
    if (quote.depositBasis !== 'percent_of_total' && quote.depositBasis !== 'fixed_amount') {
      return false;
    }
    if (quote.depositRequired === null || quote.depositRequired === undefined) return false;
    // Stored money reads back as a plain decimal literal; the
    // literal guard keeps NaN / Infinity / exponent forms out
    // before any Decimal arithmetic runs on them.
    const DECIMAL_LITERAL = /^-?\d+(\.\d+)?$/;
    if (!DECIMAL_LITERAL.test(String(quote.depositRequired as any))) return false;
    if (!DECIMAL_LITERAL.test(String(quote.totalPrice as any))) return false;
    const deposit = new Prisma.Decimal(String(quote.depositRequired as any));
    const total = new Prisma.Decimal(String(quote.totalPrice as any));
    if (deposit.comparedTo(0) <= 0) return false;
    if (deposit.comparedTo(total) > 0) return false;
    // Exactly 2dp: the amount equals its own 2dp rounding
    // (numeric comparison — a trailing-zero amount like
    // 255.00 renders as "255" and must still pass).
    if (deposit.comparedTo(new Prisma.Decimal(deposit.toFixed(2))) !== 0) return false;
    if (quote.depositBasis === 'percent_of_total') {
      if (quote.depositPercent === null || quote.depositPercent === undefined) return false;
      if (!DECIMAL_LITERAL.test(String(quote.depositPercent as any))) return false;
      const fraction = new Prisma.Decimal(String(quote.depositPercent as any));
      if (fraction.comparedTo(0) <= 0 || fraction.comparedTo(1) > 0) {
        return false;
      }
      const expected = new Prisma.Decimal(total.times(fraction).toFixed(2));
      return deposit.comparedTo(expected) === 0;
    }
    return quote.depositPercent === null || quote.depositPercent === undefined;
  } catch {
    return false;
  }
}

/** Mission Phase B.1 (DEC-B1-1): the issue-time material check,
 *  evaluated on the STORED quote row — never on what the caller
 *  sent. A draft may issue only when its recorded material still
 *  resolves to an active Material row:
 *  - 'missing': no code recorded (a legacy draft is completed
 *    by re-composition, exactly like a term-less draft);
 *  - 'unknown': the recorded code no longer resolves in the
 *    catalogue;
 *  - 'inactive': the catalogue deactivated it after composition;
 *  - 'valid': present and active.
 *  Quotes already ISSUED before B.1 are untouched: the gate
 *  that uses this runs only on the DRAFT -> ISSUED transition,
 *  never at acceptance or on any read path. */
export async function storedQuoteMaterialState(
  quote: QuoteRow,
): Promise<'missing' | 'unknown' | 'inactive' | 'valid'> {
  const code = quote.materialCode ?? null;
  if (code === null) return 'missing';
  const material = await prisma.material.findUnique({ where: { code } });
  if (!material) return 'unknown';
  if (!material.isActive) return 'inactive';
  return 'valid';
}

// ---------------------------------------------------------------------------
// G7 — issue + customer response
// ---------------------------------------------------------------------------

export async function issueQuote(
  actorUserId: string,
  requestId: string,
  quoteId: string,
  now: Date = new Date(),
): Promise<QuoteRequestAdminView> {
  const row = await loadRequest(requestId);
  const quotes = await loadQuotes(requestId);
  const quote = quotes.find((entry) => entry.id === quoteId);
  if (!quote) throw new NotFoundError('Quote');
  if (quote.status !== 'DRAFT') {
    throw new ValidationError(`only a draft quote can be issued (status is ${quote.status})`);
  }
  // Mission Stage 4.1 (D1), hardened by the Verification
  // Closure: a quote is never issued without VALID payment
  // terms — no default is invented, ever. The draft stays a
  // draft; the admin re-composes it with terms. The check is
  // evaluated on the stored row (hasValidStoredQuotePaymentTerms)
  // and applies to EVERY draft, regardless of the
  // paymentTermsContractVersion marker (which remains as
  // provenance only): the Stage-4.1 gate keyed on the caller
  // supplying the paymentTerms key, so a caller using the
  // pre-4.1 input shape — an old cached compose client —
  // could still issue a term-less quote, and a draft whose
  // stored terms were incomplete or inconsistent passed on
  // the strength of its basis string alone. Quotes already
  // ISSUED before this change are untouched: this gate runs
  // only on the DRAFT -> ISSUED transition, never at
  // acceptance or on any read path.
  if (!hasValidStoredQuotePaymentTerms(quote)) {
    throw new ValidationError(
      'QUOTE_PAYMENT_TERMS_REQUIRED: this quote carries no valid payment terms — compose it with payment terms before issuing; no default terms are invented',
      undefined,
      ERROR_REASONS.QUOTE_PAYMENT_TERMS_REQUIRED,
    );
  }
  // Mission Phase B.1 (DEC-B1-1): a quote is never issued
  // without a recorded, valid material — no default is
  // invented and nothing is inferred from the request's
  // configuration. The check is evaluated on the stored row
  // against the live catalogue (storedQuoteMaterialState) and
  // applies to EVERY draft, legacy ones included: a draft
  // composed before B.1 is completed by re-composition with a
  // material, exactly like a term-less draft under the gate
  // above. Quotes already ISSUED are untouched — this gate
  // runs only on the DRAFT -> ISSUED transition.
  const materialState = await storedQuoteMaterialState(quote);
  if (materialState === 'missing') {
    throw new ValidationError(
      'QUOTE_MATERIAL_REQUIRED: this quote carries no recorded material — compose it with a material before issuing; no material is inferred from the request configuration',
      undefined,
      ERROR_REASONS.QUOTE_MATERIAL_REQUIRED,
    );
  }
  if (materialState === 'unknown') {
    throw new ValidationError(
      `QUOTE_MATERIAL_UNKNOWN: the material recorded on this quote (${quote.materialCode}) is not in the material catalogue — re-compose it with a valid material before issuing`,
      undefined,
      ERROR_REASONS.QUOTE_MATERIAL_UNKNOWN,
    );
  }
  if (materialState === 'inactive') {
    throw new ValidationError(
      `QUOTE_MATERIAL_INACTIVE: the material recorded on this quote (${quote.materialCode}) is no longer active in the catalogue — re-compose it with an active material before issuing`,
      undefined,
      ERROR_REASONS.QUOTE_MATERIAL_INACTIVE,
    );
  }
  assertRequestTransition(row.status, 'QUOTED');
  if (now.getTime() > new Date(quote.validUntil).getTime()) {
    throw new ValidationError(
      'the quote validity has already lapsed — compose a new draft with a future validUntil',
    );
  }
  await prisma.$transaction(async (tx) => {
    await tx.quote.update({
      where: { id: quoteId },
      data: { status: 'ISSUED', issuedAt: now },
    });
    await tx.quoteRequest.update({ where: { id: requestId }, data: { status: 'QUOTED' } });
    await audit(tx, actorUserId, AuditAction.QUOTE_ISSUED, `quote-request:${requestId}:quote:${quoteId}`, {
      old: { requestStatus: row.status, quoteStatus: 'DRAFT' },
      new: {
        requestStatus: 'QUOTED',
        quoteStatus: 'ISSUED',
        totalPrice: Number(quote.totalPrice),
        validUntil: iso(quote.validUntil),
        paymentTerms: quotePaymentTermsView(quote),
        termsAuthorId: quote.paymentTermsSetById ?? null,
        materialCode: quote.materialCode ?? null,
      },
    });
  });
  return getQuoteRequestAdmin(requestId, actorUserId, now);
}

export async function respondToQuote(
  userId: string,
  requestId: string,
  decision: 'accept' | 'decline',
  now: Date = new Date(),
): Promise<RespondToQuoteView> {
  const row = await loadOwnRequest(userId, requestId);
  const quotes = await loadQuotes(requestId);
  const fresh = await expireIfLapsed(row, quotes, userId, now, `${decision}-attempt`);
  if (fresh.row.status === 'EXPIRED') {
    throw new ValidationError('QUOTE_EXPIRED: this quote is no longer valid — its validity window has lapsed');
  }
  const target = decision === 'accept' ? 'ACCEPTED' : 'DECLINED';
  assertRequestTransition(fresh.row.status, target);
  const issued = fresh.quotes.find((quote) => quote.status === 'ISSUED');
  if (!issued) {
    throw new ValidationError(`no issued quote is awaiting a response (status is ${fresh.row.status})`);
  }
  if (decision === 'decline') {
    await prisma.$transaction(async (tx) => {
      await tx.quote.update({
        where: { id: issued.id },
        data: { status: 'DECLINED', respondedAt: now },
      });
      await tx.quoteRequest.update({ where: { id: requestId }, data: { status: 'DECLINED' } });
      await audit(tx, userId, AuditAction.QUOTE_DECLINED, `quote-request:${requestId}:quote:${issued.id}`, {
        old: { requestStatus: 'QUOTED', quoteStatus: 'ISSUED' },
        new: { requestStatus: 'DECLINED', quoteStatus: 'DECLINED', totalPrice: Number(issued.totalPrice) },
      });
    });
    return getMyQuoteRequest(userId, requestId, now);
  }

  // Accept (G8): the status transition, the order, its snapshot
  // and the audit rows commit or roll back together.
  let createdOrder: QuoteAcceptanceOrderRef | null = null;
  await prisma.$transaction(async (tx) => {
    // The atomic guard: the transition lands only while the
    // request is still QUOTED. A concurrent accept that loses
    // the race sees count 0 here and fails cleanly — exactly one
    // order can ever be created per quote.
    const moved = await tx.quoteRequest.updateMany({
      where: { id: requestId, status: 'QUOTED' },
      data: { status: 'ACCEPTED' },
    });
    if (moved.count !== 1) {
      throw new ValidationError(
        'the quote request is no longer awaiting a response — it may already have been accepted',
      );
    }
    // Idempotency backstop, keyed on the unique Order.quoteId
    // link: even if a request's status were rewritten to QUOTED
    // after conversion, a second accept cannot create a second
    // order for the same quote.
    const existing = await tx.order.findUnique({ where: { quoteId: issued.id } });
    if (existing) {
      throw new ValidationError('this quote has already been converted to an order');
    }
    await tx.quote.update({
      where: { id: issued.id },
      data: { status: 'ACCEPTED', respondedAt: now },
    });
    // The order's holder: the Customer row for this user (the
    // request captured it at creation when one existed; upsert
    // covers a holder whose row appears only now).
    const customer = await tx.customer.upsert({
      where: { userId },
      create: { userId },
      update: {},
    });
    const totalPrice = Number(issued.totalPrice);
    const snapshot = buildQuoteOrderSnapshot(fresh.row, issued, now);
    const configuration = (fresh.row.configuration ?? {}) as Record<string, unknown>;
    const configProduct = (configuration.product ?? {}) as Record<string, unknown>;
    const dimensions =
      configuration.dimensions !== null &&
      typeof configuration.dimensions === 'object' &&
      !Array.isArray(configuration.dimensions)
        ? structuredClone(configuration.dimensions)
        : {};
    const order = await tx.order.create({
      data: {
        customerId: (customer as { id: string }).id,
        orderNumber: generateQuoteOrderNumber(now),
        status: 'pending_review',
        // Copied from the issued quote — never recomputed. The
        // composed total carries no separate tax or shipping
        // component (see the snapshot's recorded basis).
        subtotal: totalPrice,
        tax: 0,
        shippingCost: 0,
        total: totalPrice,
        currency: issued.currency,
        // No delivery address exists in the quote flow; it is
        // collected later. The columns are nullable for exactly
        // this source (migration 20261207090000).
        shippingAddress: Prisma.DbNull,
        shippingName: null,
        shippingPhone: null,
        shippingEmail: null,
        notes: fresh.row.note ?? null,
        metadata: { source: 'managed_quote', quoteId: issued.id, quoteRequestId: requestId },
        quoteId: issued.id,
        items: {
          create: [
            {
              productType:
                typeof configProduct.type === 'string'
                  ? configProduct.type
                  : (fresh.row.productSlug ?? 'custom'),
              quantity: fresh.row.quantity,
              dimensions: dimensions as any,
              // Mission Phase B.1: the approved material, copied
              // verbatim from the issued quote row — the column
              // createPO reads for its material demand. A legacy
              // issued quote (NULL) leaves the column NULL,
              // exactly as before B.1. The value never comes
              // from the request configuration or any client
              // input: respondToQuote takes no body at all.
              material: issued.materialCode ?? undefined,
              productId: fresh.row.productId ?? (fresh.row.productSlug ? await resolveProductIdBySlug(fresh.row.productSlug) : undefined),
              designId: fresh.row.designId ?? undefined,
              config: structuredClone(configuration) as any,
              unitPrice: Number(issued.unitPrice),
              totalPrice,
            },
          ],
        },
      },
    });
    const created = order as unknown as { id: string; orderNumber: string };
    // Phase A (X1 — DEC-3 Option 1): claim the request's design
    // for the new order, inside this same transaction. The
    // request resolves its design by designId when it names a
    // saved design, and by its unique sessionId when it is
    // session-only — a customer is never required to save a
    // final design before a quote can be issued, and issuance
    // never requires one. The guard set is checkout's claim
    // pattern (OrderService.createOrder's design link),
    // re-checked here atomically: the design must still be
    // unclaimed (orderId null), still in DRAFT lifecycle, and
    // held by the accepting customer. Held means the same
    // thing request creation judged: ownerId is the
    // authenticated user (identity comes from the auth
    // context, never the body), or — for a holderless design —
    // held through the session reference (on the session path
    // the design is resolved BY that sessionId; on the
    // designId path the request's sessionId must match the
    // design's). The conditional updateMany is a single
    // atomic write: if any guard fails it updates 0 rows and
    // the whole acceptance rolls back — no partial order, no
    // accepted quote, no claim — and a concurrent acceptance
    // of another request naming the same design cannot also
    // claim it (the loser sees count 0 here; Design.orderId
    // is unique besides). The claim is a link write only:
    // orderId is not an input to the approval content hash,
    // so claiming can never invalidate a snapshot. A request
    // carrying neither a designId nor a sessionId claims
    // nothing — the pre-Phase-A behaviour for design-less
    // requests is unchanged.
    const claimDesignId = fresh.row.designId ?? null;
    const claimSessionId = fresh.row.sessionId ?? null;
    if (claimDesignId !== null || claimSessionId !== null) {
      const heldBy: Record<string, unknown>[] = [{ ownerId: userId }];
      if (claimDesignId !== null) {
        if (claimSessionId !== null) {
          heldBy.push({ ownerId: null, sessionId: claimSessionId });
        }
      } else {
        heldBy.push({ ownerId: null });
      }
      const claimed = await tx.design.updateMany({
        where: {
          ...(claimDesignId !== null
            ? { id: claimDesignId }
            : { sessionId: claimSessionId }),
          orderId: null,
          lifecycleStatus: 'DRAFT',
          OR: heldBy,
        },
        data: { orderId: created.id },
      });
      if (claimed.count !== 1) {
        throw new ConflictError(
          'DESIGN_CLAIM_CONFLICT: the design linked to this quote cannot be claimed for a new order — it may already belong to another order, no longer be a draft, or no longer be held by you; the acceptance has not been recorded',
          ERROR_REASONS.DESIGN_CLAIM_CONFLICT,
        );
      }
    }
    await tx.orderQuoteSnapshot.create({
      data: { orderId: created.id, quoteId: issued.id, snapshot: snapshot as any },
    });
    // Mission Stage 4.1: transfer the accepted terms into the
    // order's terms row, inside THIS transaction — the stored
    // deposit amount is copied verbatim, never recomputed, and
    // setById carries the composing admin (the terms' author of
    // record, D7) through. A legacy issued quote (no terms)
    // creates NO row: its acceptance is byte-identical to the
    // pre-4.1 behaviour. Any failure here rolls the whole
    // acceptance back (quote stays ISSUED, request stays
    // QUOTED, no order, no snapshot, no terms).
    if (issued.depositBasis) {
      await tx.orderPaymentTerms.create({
        data: {
          orderId: created.id,
          depositRequired: issued.depositRequired as any,
          depositBasis: issued.depositBasis,
          depositPercent: (issued.depositPercent ?? null) as any,
          currency: issued.currency,
          setById: issued.paymentTermsSetById ?? 'unknown',
        },
      });
    }
    await audit(tx, userId, AuditAction.QUOTE_ACCEPTED, `quote-request:${requestId}:quote:${issued.id}`, {
      old: { requestStatus: 'QUOTED', quoteStatus: 'ISSUED' },
      new: {
        requestStatus: 'ACCEPTED',
        quoteStatus: 'ACCEPTED',
        totalPrice,
        orderId: created.id,
        orderNumber: created.orderNumber,
        materialCode: issued.materialCode ?? null,
      },
    });
    await audit(tx, userId, AuditAction.ORDER_CREATED_FROM_QUOTE, `order:${created.id}`, {
      old: null,
      new: {
        orderNumber: created.orderNumber,
        quoteId: issued.id,
        quoteRequestId: requestId,
        total: totalPrice,
        currency: issued.currency,
      },
    });
    createdOrder = { id: created.id, orderNumber: created.orderNumber };
  });
  const view = await getMyQuoteRequest(userId, requestId, now);
  return { ...view, order: createdOrder! };
}
