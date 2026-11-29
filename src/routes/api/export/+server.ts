import { error } from '@sveltejs/kit';
import { UserError } from '#lib/server/docx/edit.js';
import { PACKAGE_EXT, exportWorkflows } from '#lib/server/exchange.js';
import { translate } from '#lib/i18n/translate.js';
import type { RequestHandler } from './$types';

/** GET ?ids=a,b (none = all) &runs=1 (include cases) → a `.dokstep` file. */
export const GET: RequestHandler = async ({ url, locals }) => {
	const ids = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean);
	let data: Uint8Array;
	try {
		data = await exportWorkflows(ids, url.searchParams.get('runs') === '1');
	} catch (e) {
		if (e instanceof UserError) error(404, translate(locals.lang, e.key, e.params));
		throw e;
	}
	const name = `dokstep-${new Date().toISOString().slice(0, 10)}${PACKAGE_EXT}`;
	return new Response(data as BodyInit, {
		headers: {
			'Content-Type': 'application/zip',
			'Content-Disposition': `attachment; filename="${name}"`
		}
	});
};
