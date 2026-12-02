import { defineConfig } from "vitest/config";
// Dieline admin over HTTP on a local scratch Postgres (needs DATABASE_URL, NODE_ENV=test).
export default defineConfig({ test: { environment: "node", include: ["src/modules/dielines/dielines.db.integration.test.ts"], fileParallelism: false, testTimeout: 30000, hookTimeout: 30000 } });
