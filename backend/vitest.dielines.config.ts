import { defineConfig } from "vitest/config";
// Dieline admin: pure tests (no Redis, no DB).
export default defineConfig({ test: { environment: "node", include: ["src/services/dielines/*.test.ts"], testTimeout: 30000 } });
