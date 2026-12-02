import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Batch T110 — customer-facing dates follow the page language
 * instead of the browser default (which showed US-format dates on
 * Arabic pages). T110b — the reviewer's decision on the flagged
 * choice: Arabic uses "ar-EG-u-nu-latn": Gregorian calendar,
 * Arabic month names, Latin digits.
 */
export function formatDate(value: string | number | Date, language: string): string {
  const date = value instanceof Date ? value : new Date(value)
  return date.toLocaleDateString(language === "ar" ? "ar-EG-u-nu-latn" : "en-US")
}

export function formatFileSize(bytes: number): string {
  if (bytes === 0) return "0 Bytes"

  const k = 1024
  const sizes = ["Bytes", "KB", "MB", "GB", "TB"]
  const i = Math.floor(Math.log(bytes) / Math.log(k))

  return Math.round(bytes / Math.pow(k, i) * 100) / 100 + " " + sizes[i]
}
