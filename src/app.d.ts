// See https://svelte.dev/docs/kit/types#app.d.ts
import type { Lang } from '#lib/i18n/translate.js';

declare global {
	/** App version from package.json (vite.config.ts). */
	const __APP_VERSION__: string;

	namespace App {
		interface Locals {
			/** Interface language of this request (see hooks.server.ts). */
			lang: Lang;
		}
	}
}
