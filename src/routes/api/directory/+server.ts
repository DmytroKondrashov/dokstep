import { error, json } from '@sveltejs/kit';
import { cleanAttrs, isEntryKind } from '#lib/directory.js';
import { deleteEntry, listDirectory, saveEntry } from '#lib/server/db.js';
import { translate } from '#lib/i18n/translate.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => json(listDirectory());

/**
 * POST { id?, kind, attrs } → the saved entry. Without an id, an entry of the same kind and
 * name is updated instead of duplicated.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	const body = (await request.json()) as { id?: unknown; kind?: unknown; attrs?: unknown };
	if (!isEntryKind(body.kind)) error(400, translate(locals.lang, 'err.badData'));
	const attrs = cleanAttrs(body.kind, body.attrs);
	if (!attrs.name) error(400, translate(locals.lang, 'dir.nameRequired'));
	const id = typeof body.id === 'string' && body.id ? body.id : undefined;
	return json(saveEntry({ id, kind: body.kind, attrs }));
};

export const DELETE: RequestHandler = async ({ url }) => {
	const id = url.searchParams.get('id');
	if (id) deleteEntry(id);
	return json({ ok: true });
};
