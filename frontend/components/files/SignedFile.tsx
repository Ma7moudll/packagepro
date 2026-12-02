"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { ImgHTMLAttributes, AnchorHTMLAttributes, MouseEvent } from "react"
import { signedFiles } from "@/lib/files/signed-file-client"

/**
 * Resolves a stored-file URL to a short-lived signed link, re-requesting one
 * (and so re-checking permission) before it expires or after a load failure.
 * Ordinary URLs (S3/CDN, blob:, data:) pass through unchanged.
 */
export function useSignedFileUrl(value: string | null | undefined) {
  const needsSigning = !!value && /\/api\/files\//.test(value)
  const [src, setSrc] = useState<string | null>(needsSigning ? null : value ?? null)
  const [failed, setFailed] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastRetry = useRef(0)
  const expiresAt = useRef<number | null>(null)

  const load = useCallback(async () => {
    if (!value) { setSrc(null); return }
    try {
      const r = await signedFiles.resolve(value)
      setSrc(r.url); setFailed(false); expiresAt.current = r.expiresAt
      if (timer.current) clearTimeout(timer.current)
      if (r.expiresAt) {
        const wait = Math.max(5_000, r.expiresAt * 1000 - Date.now() - 30_000)
        timer.current = setTimeout(() => { signedFiles.forget(value); void load() }, wait)
      }
    } catch { setSrc(null); setFailed(true) }
  }, [value])

  useEffect(() => { void load(); return () => { if (timer.current) clearTimeout(timer.current) } }, [load])

  // The image failed (for example the link expired in a background tab): ask again, at most every 5 seconds.
  const retry = useCallback(() => {
    if (!value || Date.now() - lastRetry.current < 5_000) return
    lastRetry.current = Date.now(); signedFiles.forget(value); void load()
  }, [value, load])

  const expired = useCallback(() => expiresAt.current !== null && expiresAt.current * 1000 - 5_000 <= Date.now(), [])
  const refreshNow = useCallback(async () => {
    if (!value) return null
    signedFiles.forget(value)
    const r = await signedFiles.resolve(value)
    expiresAt.current = r.expiresAt; setSrc(r.url)
    return r.url
  }, [value])

  return { src, failed, retry, expired, refreshNow }
}

export function SignedImg({ src, onError, ...rest }: Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & { src: string }) {
  const s = useSignedFileUrl(src)
  if (!s.src) return <span data-file-unavailable={s.failed ? "true" : undefined} className={rest.className} aria-label={rest.alt} />
  // eslint-disable-next-line @next/next/no-img-element
  return <img {...rest} src={s.src} onError={(e) => { s.retry(); onError?.(e) }} />
}

/**
 * A link whose href IS the signed URL, resolved when it renders and re-signed
 * before it expires, so click, middle-click and "open in new tab" all work.
 * Every signed link was issued after a server-side permission check. A click on
 * a link that has already expired (for example a long-idle background tab)
 * asks for a fresh one first. Until the first link arrives, or if the user may
 * not read the file, the anchor has no href and does nothing.
 */
export function SignedFileLink({ href, onClick, children, ...rest }: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { href: string }) {
  const isStored = /\/api\/files\//.test(href)
  const s = useSignedFileUrl(href)
  const linkHref = isStored ? s.src ?? undefined : href
  const open = async (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e)
    if (!isStored || e.defaultPrevented) return
    if (s.expired()) {
      e.preventDefault()
      try {
        const fresh = await s.refreshNow()
        if (fresh) window.open(fresh, rest.target === "_self" ? "_self" : "_blank", "noopener,noreferrer")
      } catch { /* not allowed any more: stay on the page */ }
    }
  }
  return <a {...rest} href={linkHref} onClick={open} data-signed-link={isStored ? "true" : undefined}>{children}</a>
}
