import { error, json } from '@sveltejs/kit';
import { UserError } from '#lib/server/docx/edit.js';
import { importPackage } from '#lib/server/exchange.js';
import { translate } from '#lib/i18n/translate.js';
import type { RequestHandler } from './$types';

/** POST multipart `file` (.dokstep) → { workflows, runs, droppedMarks }. Adds, never overwrites. */
export const POST: RequestHandler = async ({ request, locals }) => {
	const file = (await request.formData()).get('file');
	if (!(file instanceof File)) error(400, translate(locals.lang, 'err.noFile'));
	try {
		return json(await importPackage(new Uint8Array(await file.arrayBuffer()), locals.lang));
	} catch (e) {
		if (e instanceof UserError) error(400, translate(locals.lang, e.key, e.params));
		console.error('Import failed:', e);
		error(500, translate(locals.lang, 'err.importFailed'));
	}
};
