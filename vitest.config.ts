import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@parikshahub/shared': path.resolve(__dirname, 'packages/shared/src/index.ts'),
      '@parikshahub/event-contracts': path.resolve(__dirname, 'packages/event-contracts/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
