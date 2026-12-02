// @ts-check
import { defineConfig } from 'astro/config';

// AISPulse: static Astro build + Pages Functions on Cloudflare Pages, served at aispulse.sujikumar.com.
export default defineConfig({
  site: 'https://aispulse.sujikumar.com',
  output: 'static',
  outDir: './dist',
  build: { format: 'directory', inlineStylesheets: 'auto' },
  trailingSlash: 'ignore',
});
