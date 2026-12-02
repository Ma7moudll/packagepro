export const db: any = { orders: {}, reviews: {}, templates: {}, templateUpdates: [], users: {}, reviewList: [], reviewListArgs: null }
export const prismaMock = () => ({
  prisma: {
    order: { findUnique: async ({ where }: any) => db.orders[where.id] ?? null },
    review: {
      findUnique: async ({ where }: any) => db.reviews[where.orderId] ?? null,
      findMany: async (args: any) => { db.reviewListArgs = args; return db.reviewList; },
      count: async () => db.reviewList.length,
    },
    template: {
      findUnique: async ({ where }: any) => db.templates[where.id] ?? null,
      update: async ({ where }: any) => { db.templateUpdates.push(where.id); return db.templates[where.id] },
      findMany: async ({ where }: any) => Object.values(db.templates).filter((t: any) => where.isPublic === undefined || t.isPublic === where.isPublic),
    },
    user: { findUnique: async ({ where }: any) => db.users[where.id] ?? null },
  },
})
;(globalThis as any).__prisma = prismaMock()
