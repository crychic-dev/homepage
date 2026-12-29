import { getRelativeLocaleUrl } from 'astro:i18n';
import type { Locale } from './i18n';

export type PageRoute = 'home' | 'download';

export function pagePath(locale: Locale, route: PageRoute) {
  return getRelativeLocaleUrl(locale, route === 'home' ? '' : route);
}
