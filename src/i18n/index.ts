import en from './en.ts';
import zhHans from './zh-Hans.ts';
import zhHant from './zh-Hant.ts';
import ja from './ja.ts';

export const defaultLocale = 'en';
export const messages = { en, 'zh-Hans': zhHans, 'zh-Hant': zhHant, ja } satisfies Record<string, typeof en>;
export type Locale = keyof typeof messages;
export const locales = Object.keys(messages) as Locale[];

export function localizedPaths() {
  return locales
    .filter((locale) => locale !== defaultLocale)
    .map((locale) => ({ params: { lang: locale.toLowerCase() }, props: { locale } }));
}
