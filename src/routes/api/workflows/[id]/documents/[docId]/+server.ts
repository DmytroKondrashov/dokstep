import { error, json } from '@sveltejs/kit';
import {
	type ParaChange,
	applyParaChange,
	keyOf,
	keyParts,
	mergeTouched,
	partTexts,
	remapMarks,
	shiftMarks,
	splitTouched,
	textEdits
} from '#lib/editor.js';
import { getDocument, getWorkflow, saveDocumentEdit, undoDocumentEdit } from '#lib/server/db.js';
import { UserError } from '#lib/server/docx/edit.js';
import { documentOperation, documentPreview, editDocumentText } from '#lib/server/documents.js';
import { translate } from '#lib/i18n/translate.js';
import type { DocPreview, Mark, RunFormat } from '#lib/types.js';
import type { RequestHandler } from './$types';

type Body =
	| { action: 'undo' }
	| { action: 'edit'; para: string; text: string }
	| { action: 'split'; para: string; text?: string; at: number }
	| { action: 'merge'; para: string; text?: string; with: 'prev' | 'next' }
	| { action: 'delete'; para: string }
	| { action: 'format'; para: string; text?: string; start: number; end: number; set: RunFormat }
	| { action: 'addRow'; para: string; text?: string }
	| { action: 'deleteRow'; para: string };

/** Two previews hold the same text in every paragraph. */
const sameText = (a: DocPreview, b: DocPreview) =>
	JSON.stringify(Object.entries(a.text).sort()) === JSON.stringify(Object.entries(b.text).sort());

/** `b` is `a` with exactly `change` applied (every other part untouched). */
function matchesChange(a: DocPreview, b: DocPreview, c: ParaChange): boolean {
	const others = (pv: DocPreview) =>
		Object.entries(pv.text)
			.filter(([k]) => keyParts(k).part !== c.part)
			.sort();
	return (
		JSON.stringify(partTexts(b, c.part)) ===
			JSON.stringify(applyParaChange(partTexts(a, c.part), c)) &&
		JSON.stringify(others(a)) === JSON.stringify(others(b))
	);
}

/**
 * Edit an example document in place. Every action may first set the paragraph's text (the
 * paragraph being typed in), then:
 *   edit — nothing more; split — split at `at`; merge — join with the previous / next
 *   paragraph; delete — remove it; format — bold/italic/underline/size on [start, end);
 *   addRow / deleteRow — copy / remove the table row it is in; undo — back one version.
 * The result is read back and must match what the action promised; the document and its
 * moved marks are then stored together (one transaction, one undo level).
 * → { preview, marks, dropped, canUndo, focus? }
 */
export const POST: RequestHandler = async ({ params, request, locals }) => {
	const wf = getWorkflow(params.id);
	const doc = getDocument(params.docId);
	if (!wf || !doc || doc.workflowId !== wf.id)
		error(404, translate(locals.lang, 'err.docNotFound'));
	const stepDoc = wf.steps.flatMap((s) => s.docs).find((d) => d.id === params.docId);
	if (!stepDoc) error(409, translate(locals.lang, 'err.docNotSaved'));
	const format = stepDoc.format ?? 'docx';
	const body = (await request.json()) as Body;

	if (body.action === 'undo') {
		const r = undoDocumentEdit(wf, params.docId);
		if (!r) error(409, translate(locals.lang, 'err.nothingToUndo'));
		return json({ ...r, dropped: 0, canUndo: false });
	}

	const para = String(body.para ?? '');
	if (doc.preview.text[para] === undefined)
		error(400, translate(locals.lang, 'err.paragraphNotFound'));
	const { part, index } = keyParts(para);

	let data = doc.data;
	let preview = doc.preview;
	let marks: Mark[] = wf.steps.flatMap((s) => s.marks).filter((m) => m.docId === params.docId);
	let dropped = 0;
	let focus: { para: string; at: number } | null = null;

	try {
		// 1. the paragraph's new text (what was typed before Enter, Backspace, a format button…)
		const text = 'text' in body && typeof body.text === 'string' ? body.text : undefined;
		if (text !== undefined && text !== preview.text[para]) {
			if (format === 'txt' && /[\r\n]/.test(text)) throw new UserError('err.txtLineBreak');
			const edits = textEdits(preview.text[para], text);
			data = await editDocumentText(format, data, para, text);
			const next = await documentPreview(format, data);
			if (next.text[para] !== text) throw new Error('text edit did not read back');
			const moved = shiftMarks(marks, params.docId, para, edits);
			marks = moved.marks;
			dropped += moved.dropped;
			preview = next;
		}

		// 2. the operation itself
		if (body.action !== 'edit') {
			const first = body.action === 'merge' && body.with === 'prev' ? keyOf(part, index - 1) : para;
			if (body.action === 'merge' && body.with === 'prev' && index === 0)
				throw new UserError('err.firstParagraph');
			const op =
				body.action === 'split'
					? { kind: 'split' as const, para, at: Number(body.at) }
					: body.action === 'merge'
						? { kind: 'merge' as const, para: first }
						: body.action === 'format'
							? {
									kind: 'format' as const,
									para,
									start: Number(body.start),
									end: Number(body.end),
									set: body.set ?? {}
								}
							: { kind: body.action, para };
			const r = await documentOperation(format, data, op);
			const next = await documentPreview(format, r.data);
			const c = r.change;
			// never store a document that does not read back as the action promised
			if (c ? !matchesChange(preview, next, c) : !sameText(preview, next))
				throw new Error(`${body.action} did not read back as expected`);

			if (c) {
				const touched =
					body.action === 'split'
						? splitTouched(part, index, Number(body.at))
						: body.action === 'merge'
							? mergeTouched(part, keyParts(first).index, preview.text[first].length)
							: undefined;
				const moved = remapMarks(marks, params.docId, c, touched);
				marks = moved.marks;
				dropped += moved.dropped;
			}
			if (body.action === 'split') focus = { para: keyOf(part, index + 1), at: 0 };
			else if (body.action === 'merge') focus = { para: first, at: preview.text[first].length };
			else if (body.action === 'addRow' && c) focus = { para: keyOf(part, c.at), at: 0 };
			else if (body.action === 'format') focus = { para, at: Number(body.end) };
			data = r.data;
			preview = next;
		}
	} catch (e) {
		if (e instanceof UserError) error(400, translate(locals.lang, e.key, e.params));
		console.error('Document edit failed:', e);
		error(500, translate(locals.lang, 'err.editFailed'));
	}

	if (data === doc.data) return json({ preview, marks, dropped: 0, canUndo: doc.canUndo, focus });
	saveDocumentEdit(wf, params.docId, data, preview, marks);
	return json({ preview, marks, dropped, canUndo: true, focus });
};
