import { error, json } from '@sveltejs/kit';
import { translate } from '#lib/i18n/translate.js';
import { restoreDatabase } from '#lib/server/db.js';
import { UserError } from '#lib/server/errors.js';
import type { RequestHandler } from './$types';

/**
 * POST multipart `file` (a backup from GET /api/backup) → replaces ALL data.
 * → { counts: { workflows, documents, runs }, safetyCopy } — where the previous data was saved.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	const file = (await request.formData()).get('file');
	if (!(file instanceof File)) error(400, translate(locals.lang, 'err.noFile'));
	try {
		return json(restoreDatabase(new Uint8Array(await file.arrayBuffer())));
	} catch (e) {
		if (e instanceof UserError) error(400, translate(locals.lang, e.key, e.params));
		console.error('Restore failed:', e);
		error(500, translate(locals.lang, 'err.restoreFailed'));
	}
};
