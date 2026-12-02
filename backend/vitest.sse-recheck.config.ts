import {defineConfig} from 'vitest/config';
export default defineConfig({test:{environment:'node',include:['src/modules/analytics/sse-recheck.integration.test.ts'],fileParallelism:false,testTimeout:70000,hookTimeout:30000}});
