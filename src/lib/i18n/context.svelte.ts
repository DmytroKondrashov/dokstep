import { getContext, setContext } from 'svelte';
import { LANG_COOKIE, type Lang, LOCALES, type T, translate } from './translate.ts';

/** The page's interface language; `t()` reads it, so templates re-render on a switch. */
export class I18n {
	lang = $state<Lang>('uk');

	constructor(lang: Lang) {
		this.lang = lang;
	}

	t: T = (key, params) => translate(this.lang, key, params);

	get locale() {
		return LOCALES[this.lang];
	}

	/** Switch now, remember it for this browser (a year), keep `<html lang>` right. */
	setLang(lang: Lang) {
		this.lang = lang;
		// biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is not in every browser Dokstep supports
		document.cookie = `${LANG_COOKIE}=${lang}; path=/; max-age=31536000; samesite=lax`;
		document.documentElement.lang = lang;
	}
}

const KEY = Symbol('i18n');

export function setI18n(lang: Lang): I18n {
	return setContext(KEY, new I18n(lang));
}

export function useI18n(): I18n {
	return getContext<I18n>(KEY);
}
