export const store: any = { order: null, users: {} }
export const prismaMock = () => ({
  prisma: {
    order: { findUnique: async () => store.order },
    user: { findUnique: async ({ where }: any) => store.users[where.id] ?? null },
  },
})

;(globalThis as any).__prisma = prismaMock()
