import { error } from '@sveltejs/kit';
import { getPreviews, getWorkflow, listRuns, undoableDocuments } from '#lib/server/db.js';
import { translate } from '#lib/i18n/translate.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, locals }) => {
	const workflow = getWorkflow(params.id);
	if (!workflow) error(404, translate(locals.lang, 'err.workflowNotFound'));
	return {
		workflow,
		previews: getPreviews(params.id),
		runs: listRuns(params.id),
		undoable: undoableDocuments(params.id)
	};
};
