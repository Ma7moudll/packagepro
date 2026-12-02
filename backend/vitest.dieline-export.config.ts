import { defineConfig } from "vitest/config";
export default defineConfig({ test: { environment: "node", include: ["src/modules/print-export/uploaded-dieline.test.ts"], testTimeout: 60000 } });
