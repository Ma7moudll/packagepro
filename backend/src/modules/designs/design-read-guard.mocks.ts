// Shared fakes for design-read-guard.test.ts (kept in a plain module so the vi.mock factories can import it).
export const db: any = { orders: {}, designs: {}, users: {} }
export const writes: any[] = []
export const audits: any[] = []
export const flags: { failAudit: boolean } = { failAudit: false }
export const redisState: { store: Record<string, string> } = { store: {} }

export const prismaMock = () => ({
  prisma: {
    auditLog: { create: async ({ data }: any) => { if (flags.failAudit) throw new Error('audit down'); audits.push(data); return data } },
    $transaction: async (fn: any) => {
      const snap = JSON.stringify(db.designs); const w = writes.length; const a = audits.length
      try { return await fn(prismaTx()) } catch (e) { db.designs = JSON.parse(snap); writes.length = w; audits.length = a; throw e }
    },
    design: {
      update: async ({ where, data }: any) => {
        writes.push({ id: where.id, data })
        db.designs[where.id] = { ...db.designs[where.id], ...data }
        return { ...db.designs[where.id], files: [], order: null }
      },
      findUnique: async ({ where }: any) => {
        const all: any[] = Object.values(db.designs)
        const d = where.id ? db.designs[where.id] : where.sessionId ? all.find((x) => x.sessionId === where.sessionId) : null
        if (!d) return null
        return { ...d, files: d.files ?? [], order: d.orderId ? db.orders[d.orderId] ?? null : null }
      },
    },
    user: { findUnique: async ({ where }: any) => db.users[where.id] ?? null },
  },
})
export const redisMock = () => ({
  getRedisClient: () => ({ get: async (k: string) => redisState.store[k] ?? null, setex: async () => 'OK' }),
})

const prismaTx = () => ({
  design: {
    update: async ({ where, data }: any) => {
      writes.push({ id: where.id, data })
      db.designs[where.id] = { ...db.designs[where.id], ...data }
      return { ...db.designs[where.id], files: [], order: null }
    },
  },
  auditLog: { create: async ({ data }: any) => { if (flags.failAudit) throw new Error('audit down'); audits.push(data); return data } },
})
