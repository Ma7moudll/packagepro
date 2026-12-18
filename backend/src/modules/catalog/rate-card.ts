export type RateCardStatus = 'draft' | 'pending_approval' | 'approved' | 'rejected' | 'archived' | 'withdrawn';

export interface RateCardLike {
  productId: string;
  materialCode: string;
  status: RateCardStatus;
  unitPrice?: number | string | { toString(): string };
  currency?: string;
  /** Inclusive quantity range the approved price covers; null = unbounded. */
  minQuantity?: number | null;
  maxQuantity?: number | null;
  /** Exact specification keys; null means the card was approved without a
   *  variant/size, so it only matches requests that also have none. */
  variantId?: string | null;
  sizeCode?: string | null;
  validFrom?: Date | null;
  validUntil?: Date | null;
  createdById: string;
}

export interface RateCardPricingKey {
  productId: string;
  materialCode: string;
  quantity: number;
  variantId?: string | null;
  sizeCode?: string | null;
  /** Custom dimensions have no approved specification key yet: a card
   *  approved without a size (null sizeCode) must never price them. */
  customDimensions?: boolean;
  now?: Date;
}

export function canApprove(card: RateCardLike, actorId: string, actorRole: string) {
  return actorRole === 'ADMIN' && card.status === 'pending_approval' && card.createdById !== actorId;
}

/** Only a draft or a rejected card may be (re)submitted. An approved card is
 *  immutable: submitting it must never reopen it to pending_approval. */
export function canSubmit(card: Pick<RateCardLike, 'status'>) {
  return card.status === 'draft' || card.status === 'rejected';
}

export function canReject(card: RateCardLike, actorId: string, actorRole: string) {
  return actorRole === 'ADMIN' && card.status === 'pending_approval' && card.createdById !== actorId;
}
export function canEdit(card: RateCardLike, actorId: string) {
  return card.createdById === actorId && (card.status === 'draft' || card.status === 'rejected');
}
export function canWithdraw(card: RateCardLike, actorId: string) {
  return card.createdById === actorId && (card.status === 'draft' || card.status === 'pending_approval');
}

function isExactMatch(card: RateCardLike, key: RateCardPricingKey): boolean {
  const now = key.now ?? new Date();
  if (key.customDimensions) return false;
  return (
    card.productId === key.productId &&
    card.materialCode === key.materialCode &&
    card.status === 'approved' &&
    (card.variantId ?? null) === (key.variantId ?? null) &&
    (card.sizeCode ?? null) === (key.sizeCode ?? null) &&
    (card.minQuantity == null || key.quantity >= card.minQuantity) &&
    (card.maxQuantity == null || key.quantity <= card.maxQuantity) &&
    (!card.validFrom || card.validFrom <= now) &&
    (!card.validUntil || card.validUntil >= now)
  );
}

/**
 * Resolve how rate cards govern pricing for one product+material:
 * - 'priced': exactly one approved card matches every pricing key.
 * - 'quote_required': no approved exact match exists (no card at all,
 *   draft/pending/rejected/archived, wrong quantity range or
 *   specification, expired, or ambiguous). Never fall back to a
 *   nearest/lowest/guessed or legacy-estimated price: a commercial
 *   price exists only with one approved exact-match card.
 */
export function resolveRateCardPricing<T extends RateCardLike>(
  cards: T[],
  key: RateCardPricingKey
): { kind: 'priced'; card: T } | { kind: 'quote_required' } {
  const governing = cards.filter(
    (c) => c.productId === key.productId && c.materialCode === key.materialCode
  );
  const matches = governing.filter((c) => isExactMatch(c, key));
  if (matches.length === 1) return { kind: 'priced', card: matches[0] };
  return { kind: 'quote_required' };
}
