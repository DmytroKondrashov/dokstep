import { error, json } from '@sveltejs/kit';
import { relocateMarks } from '#lib/editor.js';
import { getDocument, getWorkflow, saveDocumentEdit } from '#lib/server/db.js';
import { FORMATS, documentPreview, formatOf } from '#lib/server/documents.js';
import { translate } from '#lib/i18n/translate.js';
import type { DocPreview } from '#lib/types.js';
import type { RequestHandler } from './$types';

/**
 * POST multipart `file`: a new version of an example document (edited in Word, say).
 * Marks are carried over to it (see relocateMarks); ones that cannot be found are dropped
 * and counted. Undo brings the previous file and marks back.
 * → { preview, marks, dropped, canUndo }
 */
export const POST: RequestHandler = async ({ params, request, locals }) => {
	const wf = getWorkflow(params.id);
	const doc = getDocument(params.docId);
	if (!wf || !doc || doc.workflowId !== wf.id)
		error(404, translate(locals.lang, 'err.docNotFound'));
	const stepDoc = wf.steps.flatMap((s) => s.docs).find((d) => d.id === params.docId);
	if (!stepDoc) error(409, translate(locals.lang, 'err.docNotSaved'));

	const file = (await request.formData()).get('file');
	if (!(file instanceof File)) error(400, translate(locals.lang, 'err.noFile'));
	const format = stepDoc.format ?? 'docx';
	if (formatOf(file.name) !== format)
		error(400, translate(locals.lang, 'err.sameFormat', { ext: FORMATS[format].ext }));

	const data = new Uint8Array(await file.arrayBuffer());
	let preview: DocPreview;
	try {
		preview = await documentPreview(format, data);
	} catch (e) {
		console.error('Preview failed:', e);
		error(400, translate(locals.lang, 'err.unreadable', { name: file.name }));
	}
	const marks = wf.steps.flatMap((s) => s.marks).filter((m) => m.docId === params.docId);
	const moved = relocateMarks(marks, doc.preview, preview, params.docId);
	saveDocumentEdit(wf, params.docId, data, preview, moved.marks, file.name);
	return json({ preview, marks: moved.marks, dropped: moved.lost, canUndo: true });
};
