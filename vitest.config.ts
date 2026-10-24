import { defineConfig } from 'vitest/config';

/**
 * Tests run in node by default. A suite that needs a DOM declares it with a
 * `@vitest-environment jsdom` docblock, so only the DOM suites pay for it.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
