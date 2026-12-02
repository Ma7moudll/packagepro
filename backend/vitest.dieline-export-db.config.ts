import { defineConfig } from "vitest/config";
export default defineConfig({ test: { environment: "node", include: ["src/modules/print-export/uploaded-dieline.db.integration.test.ts"], fileParallelism: false, testTimeout: 60000, hookTimeout: 30000 } });
