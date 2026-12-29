// @ts-check
import { defineConfig } from 'astro/config';
import { defaultLocale, locales } from './src/i18n/index.ts';

export default defineConfig({
  site: 'https://crychic.moe',
  // Pages looks for a sibling 404.html in each locale directory.
  build: { format: 'preserve' },
  trailingSlash: 'always',
  i18n: {
    defaultLocale,
    locales,
    routing: { prefixDefaultLocale: false },
  },
});
