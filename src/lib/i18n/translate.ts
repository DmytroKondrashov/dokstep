import { en } from './en.ts';
import { uk } from './uk.ts';

/**
 * Interface languages. Only the interface is translated: what users write (process names,
 * field labels, documents) stays as they wrote it.
 */
export const LANGS = ['uk', 'en'] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = 'uk';

/** A message that depends on a number: Intl.PluralRules categories (uk: one/few/many, en: one/other). */
export interface Plural {
	one: string;
	few?: string;
	many?: string;
	other: string;
}
export type Message = string | Plural;
export type Key = keyof typeof uk;
export type Messages = Record<Key, Message>;
export type Params = Record<string, string | number>;
export type T = (key: Key, params?: Params) => string;

const DICTS: Record<Lang, Messages> = { uk, en };

/** BCP 47 locale for dates and numbers. */
export const LOCALES: Record<Lang, string> = { uk: 'uk-UA', en: 'en-GB' };

const plurals = new Map<Lang, Intl.PluralRules>();

/** `{name}` placeholders are filled from params; a Plural message picks its form by `params.n`. */
export function translate(lang: Lang, key: Key, params?: Params): string {
	let m: Message = DICTS[lang][key] ?? DICTS[DEFAULT_LANG][key] ?? key;
	if (typeof m !== 'string') {
		let rules = plurals.get(lang);
		if (!rules) {
			rules = new Intl.PluralRules(LOCALES[lang]);
			plurals.set(lang, rules);
		}
		const form = rules.select(Number(params?.n ?? 0)) as keyof Plural;
		m = m[form] ?? m.other;
	}
	return params
		? m.replace(/\{(\w+)\}/g, (all, k: string) => (k in params ? String(params[k]) : all))
		: m;
}

export const isLang = (v: unknown): v is Lang => LANGS.includes(v as Lang);

/** A saved choice wins; otherwise the browser's preferred languages decide (Ukrainian or English). */
export function pickLang(saved: string | undefined, acceptLanguage: string | null): Lang {
	if (isLang(saved)) return saved;
	for (const part of (acceptLanguage ?? '').split(',')) {
		const code = part.trim().slice(0, 2).toLowerCase();
		if (code === 'uk') return 'uk';
		if (code === 'en') return 'en';
	}
	return acceptLanguage ? 'en' : DEFAULT_LANG;
}

export const LANG_COOKIE = 'lang';
