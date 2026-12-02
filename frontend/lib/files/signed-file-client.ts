import { apiPost, API_BASE } from '@/lib/api/client'
import { createSignedFileResolver } from './signed-file'

const apiOrigin = (() => { try { return new URL(API_BASE, typeof window !== 'undefined' ? window.location.origin : undefined).origin } catch { return undefined } })()

export const signedFiles = createSignedFileResolver({
  apiOrigin,
  toAbsolute: (path) => (path.startsWith('/') && apiOrigin ? new URL(path, apiOrigin).href : path),
  sign: async (key) => {
    const res = await apiPost<{ url: string; expiresAt: number }>('/files/sign', { key })
    if (!res.success || !res.data) throw new Error('FILE_NOT_AVAILABLE')
    return res.data
  },
})
