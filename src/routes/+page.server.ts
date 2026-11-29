import { fail, redirect } from '@sveltejs/kit';
import {
	createRun,
	createWorkflow,
	deleteRun,
	deleteWorkflow,
	getRun,
	getWorkflow,
	listRuns,
	listWorkflows,
	newId
} from '#lib/server/db.js';
import { createDemoWorkflow } from '#lib/server/demo.js';
import { startValues } from '#lib/server/engine.js';
import { LOCALES, translate } from '#lib/i18n/translate.js';
import type { Step, Workflow } from '#lib/types.js';
import type { Actions, PageServerLoad } from './$types';

/** Thumbnail lines for a step: its marks in reading order, own (yellow) vs inherited (green). */
function bars(step: Step): ('own' | 'inh' | 'plain')[] {
	const own = new Set(step.fields.map((f) => f.id));
	const marks = [...step.marks].sort(
		(a, b) => a.para.localeCompare(b.para, undefined, { numeric: true }) || a.start - b.start
	);
	const out: ('own' | 'inh' | 'plain')[] = [];
	for (const m of marks.slice(0, 4)) out.push(own.has(m.fieldId) ? 'own' : 'inh', 'plain');
	return out.length ? out : ['plain', 'plain', 'plain'];
}

/** A step is complete when each of its fields is typed or filled automatically. */
function stepsDone(wf: Workflow, values: Record<string, string>) {
	return wf.steps.filter((s) => s.fields.every((f) => values[f.id]?.trim() || f.defaultFrom))
		.length;
}

export const load: PageServerLoad = () => {
	const runs = listRuns();
	const workflows = listWorkflows().map((summary) => {
		const wf = getWorkflow(summary.id)!;
		return {
			...summary,
			fields: wf.steps.reduce((n, s) => n + s.fields.length, 0),
			runs: runs.filter((r) => r.workflowId === wf.id).length,
			steps: wf.steps.map((s) => ({ name: s.name, bars: bars(s) }))
		};
	});
	const byId = new Map(listWorkflows().map((w) => [w.id, getWorkflow(w.id)!]));
	return {
		workflows,
		runs: runs.slice(0, 12).map((r) => {
			const wf = byId.get(r.workflowId)!;
			return { ...r, stepsTotal: wf.steps.length, stepsDone: stepsDone(wf, r.values) };
		})
	};
};

export const actions: Actions = {
	createWorkflow: async ({ request, locals }) => {
		const name = String((await request.formData()).get('name') ?? '').trim();
		if (!name) return fail(400, { error: translate(locals.lang, 'err.workflowName') });
		const firstStep = {
			id: newId(),
			name: translate(locals.lang, 'common.step', { n: 1 }),
			docs: [],
			fields: [],
			marks: []
		};
		redirect(303, `/workflows/${createWorkflow(name, '', { steps: [firstStep] }).id}`);
	},
	createDemo: async ({ locals }) => {
		redirect(303, `/workflows/${await createDemoWorkflow(locals.lang)}`);
	},
	deleteWorkflow: async ({ request }) => {
		deleteWorkflow(String((await request.formData()).get('id')));
	},
	createRun: async ({ request, locals }) => {
		const form = await request.formData();
		const wf = getWorkflow(String(form.get('workflowId')));
		if (!wf) return fail(404, { error: translate(locals.lang, 'err.workflowNotFound') });
		const name =
			String(form.get('name') ?? '').trim() ||
			`${wf.name} — ${new Date().toLocaleDateString(LOCALES[locals.lang])}`;
		redirect(303, `/runs/${createRun(wf.id, name, startValues(wf)).id}`);
	},
	duplicateRun: async ({ request, locals }) => {
		const source = getRun(String((await request.formData()).get('id')));
		const wf = source && getWorkflow(source.workflowId);
		if (!source || !wf) return fail(404, { error: translate(locals.lang, 'err.runNotFound') });
		const copy = createRun(
			wf.id,
			translate(locals.lang, 'run.copyName', { name: source.name }),
			startValues(wf, source.values)
		);
		redirect(303, `/runs/${copy.id}`);
	},
	deleteRun: async ({ request }) => {
		deleteRun(String((await request.formData()).get('id')));
	}
};
