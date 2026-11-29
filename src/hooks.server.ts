import type { Handle } from '@sveltejs/kit/hooks';
import { LANG_COOKIE, pickLang } from '#lib/i18n/translate.js';

/** Interface language per request: the saved choice, else the browser's languages. */
export const handle: Handle = ({ event, resolve }) => {
	const lang = pickLang(
		event.cookies.get(LANG_COOKIE),
		event.request.headers.get('accept-language')
	);
	event.locals.lang = lang;
	return resolve(event, { transformPageChunk: ({ html }) => html.replaceAll('%lang%', lang) });
};
