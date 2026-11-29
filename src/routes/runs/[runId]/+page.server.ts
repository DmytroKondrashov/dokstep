import { error } from '@sveltejs/kit';
import { getPreviews, getRun, getWorkflow, listDirectory } from '#lib/server/db.js';
import { resolveFields, resolveMarks } from '#lib/server/engine.js';
import { translate } from '#lib/i18n/translate.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	const run = getRun(params.runId);
	if (!run) error(404, translate(locals.lang, 'err.runNotFound'));
	const workflow = getWorkflow(run.workflowId);
	if (!workflow) error(404, translate(locals.lang, 'err.workflowNotFound'));
	const resolved = await resolveFields(workflow.steps, run.values);
	return {
		run,
		workflow,
		resolved,
		markValues: await resolveMarks(workflow.steps, resolved),
		previews: getPreviews(workflow.id),
		directory: listDirectory()
	};
};
