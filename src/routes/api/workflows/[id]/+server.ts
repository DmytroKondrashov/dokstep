import { error, json } from '@sveltejs/kit';
import { getWorkflow, saveWorkflow } from '#lib/server/db.js';
import { translate } from '#lib/i18n/translate.js';
import type { Workflow } from '#lib/types.js';
import type { RequestHandler } from './$types';

/** PUT { name, description, steps, rev } — the editor autosaves the whole definition. */
export const PUT: RequestHandler = async ({ params, request, locals }) => {
	if (!getWorkflow(params.id)) error(404, translate(locals.lang, 'err.workflowNotFound'));
	const body = (await request.json()) as Pick<Workflow, 'name' | 'description' | 'steps'> & {
		rev?: number;
	};
	if (!body || !Array.isArray(body.steps)) error(400, translate(locals.lang, 'err.badData'));
	return json({ updatedAt: saveWorkflow(params.id, body, Number(body.rev) || 0) });
};
