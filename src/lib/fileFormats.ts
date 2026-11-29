import type { Key } from './i18n/translate.ts';

/** Sample files Dokstep reads. */
export const SUPPORTED = /\.(docx|txt)$/i;

const HINTS: Record<string, Key> = {
	doc: 'conv.doc',
	dot: 'conv.doc',
	docm: 'conv.doc',
	odt: 'conv.odt',
	rtf: 'conv.rtf',
	pdf: 'conv.pdf',
	pages: 'conv.pages'
};

/**
 * For a file Dokstep cannot use as a sample: how to turn it into one (an i18n key).
 * Null for supported files.
 */
export function conversionHint(filename: string): Key | null {
	if (SUPPORTED.test(filename)) return null;
	const ext = filename.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
	return HINTS[ext] ?? 'conv.other';
}
