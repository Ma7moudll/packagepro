// Signed links for files stored by the backend (/api/files/<key>).
// The backend only serves those files to a logged-in caller who may read them
// (POST /api/files/sign) or to a holder of a 5 minute signed link. <img> and
// <a> cannot send the bearer token, so every local file URL goes through here.
// A signed link is a bearer URL: it is never logged and never cached longer
// than its own expiry.

export type SignResult = { url: string; expiresAt: number } // expiresAt: unix seconds

const LOCAL_PREFIX = '/api/files/'

/** The storage key if `value` points at a backend-stored file, else null. */
export function localFileKey(value: string | null | undefined, apiOrigin?: string): string | null {
  if (!value) return null
  if (value.startsWith(LOCAL_PREFIX)) return stripQuery(value.slice(LOCAL_PREFIX.length))
  try {
    const u = new URL(value)
    if (apiOrigin && u.origin === apiOrigin && u.pathname.startsWith(LOCAL_PREFIX)) {
      return stripQuery(decodeURIComponent(u.pathname.slice(LOCAL_PREFIX.length)))
    }
  } catch { /* not an absolute URL */ }
  return null
}

function stripQuery(key: string): string {
  const i = key.indexOf('?')
  return i === -1 ? key : key.slice(0, i)
}

export type SignedFileResolver = {
  /** Same URL for ordinary links; a fresh signed link for backend-stored files. */
  resolve(value: string): Promise<{ url: string; expiresAt: number | null }>
  /** Drop the cached link (after the image failed to load or the link expired). */
  forget(value: string): void
}

export function createSignedFileResolver(opts: {
  sign: (key: string) => Promise<SignResult>
  toAbsolute: (path: string) => string
  apiOrigin?: string
  now?: () => number // ms
  skewMs?: number
}): SignedFileResolver {
  const now = opts.now ?? (() => Date.now())
  const skew = opts.skewMs ?? 30_000
  const cache = new Map<string, SignResult>()
  const inflight = new Map<string, Promise<SignResult>>()
  return {
    async resolve(value) {
      const key = localFileKey(value, opts.apiOrigin)
      if (!key) return { url: value, expiresAt: null }
      const hit = cache.get(key)
      if (hit && hit.expiresAt * 1000 - skew > now()) return { url: opts.toAbsolute(hit.url), expiresAt: hit.expiresAt }
      let p = inflight.get(key)
      if (!p) {
        // Every new link is a new permission check on the server; a refused
        // request throws and nothing is cached.
        p = opts.sign(key).then((r) => { cache.set(key, r); return r }).finally(() => inflight.delete(key))
        inflight.set(key, p)
      }
      const r = await p
      return { url: opts.toAbsolute(r.url), expiresAt: r.expiresAt }
    },
    forget(value) {
      const key = localFileKey(value, opts.apiOrigin)
      if (key) cache.delete(key)
    },
  }
}
