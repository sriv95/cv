import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { cvData } from './vite-plugin-cv-data';

export default defineConfig({
  plugins: [cvData(), tailwindcss(), svelte()],
  build: {
    rolldownOptions: {
      output: {
        // Editor code is lazy-loaded (Data tab); split it so no single chunk passes the size limit.
        codeSplitting: { groups: [{ name: 'cm-view', test: /node_modules[\\/]@codemirror[\\/]view/ }, { name: 'cm', test: /node_modules[\\/](@codemirror|@lezer|codemirror|crelt|style-mod|w3c-keyname)/ }] },
      },
    },
  },
  test: { include: ['tests/**/*.test.ts'] },
});
