import type { CartItem } from "@shared/types"

/** Lines the server marked unavailable (archived catalogue variant). */
export function unavailableCartLines(items: readonly Pick<CartItem, "id" | "available">[] | undefined | null): string[] {
  return (items ?? []).filter((i) => i.available === false).map((i) => i.id)
}

export const UNAVAILABLE_LINE_LABEL = {
  en: "No longer available. Remove it to continue to checkout.",
  ar: "لم يعد متاحًا. احذفه لمتابعة إتمام الطلب.",
} as const
