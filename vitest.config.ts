import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// SWC is required so NestJS decorator metadata is emitted in tests.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['tests/**/*.spec.ts'],
    environment: 'node',
    globalSetup: ['tests/setup/global-setup.ts'],
    fileParallelism: false,
  },
});
