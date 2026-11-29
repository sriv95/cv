import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { cvData } from './vite-plugin-cv-data';

export default defineConfig({
  plugins: [cvData(), tailwindcss(), svelte()],
  test: { include: ['tests/**/*.test.ts'] },
});
