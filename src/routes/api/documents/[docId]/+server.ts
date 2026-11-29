import { error } from '@sveltejs/kit';
import { getDocumentData } from '#lib/server/db.js';
import { fileResponse } from '#lib/server/http.js';
import { translate } from '#lib/i18n/translate.js';
import type { RequestHandler } from './$types';

/** GET the original uploaded example. */
export const GET: RequestHandler = ({ params, locals }) => {
	const doc = getDocumentData(params.docId);
	if (!doc) error(404, translate(locals.lang, 'err.docNotFound'));
	return fileResponse(doc.data, doc.name);
};
