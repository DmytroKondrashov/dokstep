import JSZip from 'jszip';
import type { Document, Element, Node } from '@xmldom/xmldom';
import { type ParaChange, textEdits } from '#lib/editor.js';
import { type Key, type Params, translate } from '#lib/i18n/translate.js';
import type { RunFormat } from '#lib/types.js';
import { appendValue, replaceRange, splitAt } from './fill.ts';
import {
	childElements,
	firstChild,
	listParagraphs,
	ownRuns,
	paragraphText,
	parseXml,
	segments,
	serializeXml,
	splitKey,
	wEl
} from './xml.ts';

/** A new run with the same properties as `like` (or the paragraph mark's), holding `text`. */
function runLike(doc: Document, like: Element | null, p: Element, text: string): Element {
	const run = wEl(doc, 'r');
	const rPr = like ? firstChild(like, 'w:rPr') : firstChild(firstChild(p, 'w:pPr'), 'w:rPr');
	if (rPr) {
		const copy = rPr.cloneNode(true) as Element;
		// the paragraph-mark rPr may hold revision marks that do not belong on a run
		for (const k of childElements(copy))
			if (k.nodeName === 'w:ins' || k.nodeName === 'w:del') copy.removeChild(k);
		run.appendChild(copy);
	}
	appendValue(doc, run, text);
	return run;
}

/** Insert `text` at character `pos`, formatted like the character before it (or after, at 0). */
function insertAt(doc: Document, p: Element, pos: number, text: string) {
	splitAt(doc, p, pos);
	const segs = segments(p);
	const before = [...segs].reverse().find((s) => s.start < pos);
	if (before) {
		before.run.parentNode!.insertBefore(runLike(doc, before.run, p, text), before.run.nextSibling);
		return;
	}
	const after = segs[0]?.run ?? ownRuns(p)[0] ?? null;
	if (after) after.parentNode!.insertBefore(runLike(doc, after, p, text), after);
	else p.appendChild(runLike(doc, null, p, text)); // empty paragraph
}

/** Change paragraph `p`'s text to `text`, rewriting only the words that differ. */
export function editParagraph(doc: Document, p: Element, text: string) {
	// right to left, so each edit's offsets still match the paragraph
	for (const e of textEdits(paragraphText(p), text).reverse()) {
		if (e.end > e.start) replaceRange(doc, p, e.start, e.end, e.text, { edit: true });
		else insertAt(doc, p, e.start, e.text);
	}
}

/* ---------- paragraphs ---------- */

/** Move `node` (inside `p`) and everything after it, at every level up to `p`, into `np`. */
function moveTail(p: Element, node: Node, np: Element) {
	let cur: Node = node;
	// split each container between `p` and the node (hyperlinks, insertions, smart tags…)
	while (cur.parentNode !== p) {
		const parent = cur.parentNode as Element;
		const clone = parent.cloneNode(false) as Element;
		for (let n: Node | null = cur; n; ) {
			const next: Node | null = n.nextSibling;
			clone.appendChild(n);
			n = next;
		}
		parent.parentNode!.insertBefore(clone, parent.nextSibling);
		cur = clone;
	}
	for (let n: Node | null = cur; n; ) {
		const next: Node | null = n.nextSibling;
		np.appendChild(n);
		n = next;
	}
}

/** Section break of a paragraph (`w:pPr/w:sectPr`) — it must stay on the section's last paragraph. */
const sectPr = (p: Element) => firstChild(firstChild(p, 'w:pPr'), 'w:sectPr');

function moveSectPr(from: Element, to: Element) {
	const sp = sectPr(from);
	if (!sp) return;
	let pPr = firstChild(to, 'w:pPr');
	if (!pPr) {
		pPr = to.ownerDocument!.createElementNS(from.namespaceURI, 'w:pPr');
		to.insertBefore(pPr, to.firstChild);
	}
	pPr.appendChild(sp);
}

/** Split paragraph `p` at character `pos`; the new paragraph (same paragraph style) follows it. */
function splitParagraph(doc: Document, p: Element, pos: number) {
	splitAt(doc, p, pos);
	const np = wEl(doc, 'p');
	const pPr = firstChild(p, 'w:pPr');
	if (pPr) {
		const copy = pPr.cloneNode(true) as Element;
		const sp = firstChild(copy, 'w:sectPr');
		if (sp) copy.removeChild(sp);
		np.appendChild(copy);
	}
	const first = segments(p).find((sg) => sg.start >= pos);
	if (first) moveTail(p, first.run, np);
	p.parentNode!.insertBefore(np, p.nextSibling);
	moveSectPr(p, np); // the section now ends after the second half
}

function mergeParagraphs(p: Element, q: Element) {
	for (const n of childElements(q)) if (n.nodeName !== 'w:pPr') p.appendChild(n);
	moveSectPr(q, p);
	q.parentNode!.removeChild(q);
}

/** Remove paragraph `p`; the only paragraph of a table cell is emptied instead (Word needs one). */
function deleteParagraph(p: Element): 'removed' | 'emptied' {
	const parent = p.parentNode as Element;
	const siblings = childElements(parent).filter(
		(c) => c.nodeName === 'w:p' || c.nodeName === 'w:tbl'
	);
	if (parent.nodeName === 'w:tc' && siblings.length === 1) {
		for (const n of childElements(p)) if (n.nodeName !== 'w:pPr') p.removeChild(n);
		return 'emptied';
	}
	const prev = siblings[siblings.indexOf(p) - 1];
	if (prev?.nodeName === 'w:p') moveSectPr(p, prev);
	parent.removeChild(p);
	return 'removed';
}

/* ---------- run formatting ---------- */

function setFlag(doc: Document, rPr: Element, name: string, on: boolean, offVal = '0') {
	for (const n of childElements(rPr)) if (n.nodeName === name) rPr.removeChild(n);
	const el = wEl(doc, name.slice(2));
	// explicit "off" so a paragraph/character style cannot turn it back on
	if (!on) el.setAttribute('w:val', offVal);
	else if (name === 'w:u') el.setAttribute('w:val', 'single');
	rPr.appendChild(el);
}

/** Apply bold / italic / underline / size to characters `[start, end)` of `p`. */
function formatRange(doc: Document, p: Element, start: number, end: number, f: RunFormat) {
	splitAt(doc, p, end);
	splitAt(doc, p, start);
	const runs = [
		...new Set(
			segments(p)
				.filter((sg) => sg.start >= start && sg.start < end)
				.map((sg) => sg.run)
		)
	];
	for (const run of runs) {
		let rPr = firstChild(run, 'w:rPr');
		if (!rPr) {
			rPr = wEl(doc, 'rPr');
			run.insertBefore(rPr, run.firstChild);
		}
		if (f.b !== undefined) {
			setFlag(doc, rPr, 'w:b', f.b);
			setFlag(doc, rPr, 'w:bCs', f.b);
		}
		if (f.i !== undefined) {
			setFlag(doc, rPr, 'w:i', f.i);
			setFlag(doc, rPr, 'w:iCs', f.i);
		}
		if (f.u !== undefined) setFlag(doc, rPr, 'w:u', f.u, 'none');
		if (f.sz) {
			for (const name of ['w:sz', 'w:szCs']) {
				for (const n of childElements(rPr)) if (n.nodeName === name) rPr.removeChild(n);
				const el = wEl(doc, name.slice(2));
				el.setAttribute('w:val', String(Math.round(f.sz * 2)));
				rPr.appendChild(el);
			}
		}
	}
}

/* ---------- table rows ---------- */

function closestEl(node: Node, name: string): Element | null {
	for (let n: Node | null = node.parentNode; n; n = n.parentNode)
		if (n.nodeName === name) return n as Element;
	return null;
}

/** Paragraph indexes (in `paras`) inside `el`. */
function indexesIn(paras: Element[], el: Element): number[] {
	const inside = (p: Element) => {
		for (let n: Node | null = p; n; n = n.parentNode) if (n === el) return true;
		return false;
	};
	return paras.flatMap((p, i) => (inside(p) ? [i] : []));
}

/** Copy the row holding `p` below it, without text (formatting and cell layout kept). */
function addRowAfter(p: Element, paras: Element[]): { at: number; count: number } {
	const tr = closestEl(p, 'w:tr');
	if (!tr) throw new UserError('err.notInTable');
	const clone = tr.cloneNode(true) as Element;
	for (const t of ['w:t', 'w:tab', 'w:br', 'w:cr', 'w:noBreakHyphen', 'w:drawing', 'w:pict'])
		for (const n of Array.from(clone.getElementsByTagName(t))) n.parentNode!.removeChild(n);
	// a new row never continues a vertical merge
	for (const n of Array.from(clone.getElementsByTagName('w:vMerge'))) n.parentNode!.removeChild(n);
	tr.parentNode!.insertBefore(clone, tr.nextSibling);
	const own = indexesIn(paras, tr);
	return { at: own[own.length - 1] + 1, count: own.length };
}

function deleteRow(p: Element, paras: Element[]): { at: number; count: number } {
	const tr = closestEl(p, 'w:tr');
	if (!tr) throw new UserError('err.notInTable');
	const rows = childElements(tr.parentNode!).filter((c) => c.nodeName === 'w:tr');
	if (rows.length < 2) throw new UserError('err.lastRow');
	const own = indexesIn(paras, tr);
	tr.parentNode!.removeChild(tr);
	return { at: own[0], count: own.length };
}

/* ---------- operations on a .docx ---------- */

/**
 * A problem to show to the user (not a bug). Carries an i18n key, so each endpoint can answer
 * in the requester's language; the plain message is the Ukrainian text (logs, tests).
 */
export class UserError extends Error {
	constructor(
		readonly key: Key,
		readonly params?: Params
	) {
		super(translate('uk', key, params));
	}
}

export type DocOp =
	| { kind: 'split'; para: string; at: number }
	| { kind: 'merge'; para: string }
	| { kind: 'delete'; para: string }
	| { kind: 'format'; para: string; start: number; end: number; set: RunFormat }
	| { kind: 'addRow'; para: string }
	| { kind: 'deleteRow'; para: string };

/** Apply one operation; returns the new file and how the part's paragraph list changed. */
export async function docxOperation(
	data: Uint8Array,
	op: DocOp
): Promise<{ data: Uint8Array; change: ParaChange | null }> {
	const { part, index } = splitKey(op.para);
	const zip = await JSZip.loadAsync(data);
	const file = zip.file(part);
	if (!file) throw new UserError('err.partNotFound');
	const doc = parseXml(await file.async('string'));
	const paras = listParagraphs(doc);
	const p = paras[index];
	if (!p) throw new UserError('err.paragraphNotFound');
	const texts = paras.map(paragraphText);
	let change: ParaChange | null = null;

	switch (op.kind) {
		case 'split': {
			const t = texts[index];
			if (op.at < 0 || op.at > t.length) throw new UserError('err.badPosition');
			splitParagraph(doc, p, op.at);
			change = { part, at: index, removed: 1, inserted: [t.slice(0, op.at), t.slice(op.at)] };
			break;
		}
		case 'merge': {
			const q = paras[index + 1];
			if (!q) throw new UserError('err.lastParagraph');
			if (q.parentNode !== p.parentNode) throw new UserError('err.mergeAcrossCells');
			mergeParagraphs(p, q);
			change = { part, at: index, removed: 2, inserted: [texts[index] + texts[index + 1]] };
			break;
		}
		case 'delete': {
			const how = deleteParagraph(p);
			change = { part, at: index, removed: 1, inserted: how === 'emptied' ? [''] : [] };
			break;
		}
		case 'format':
			formatRange(doc, p, op.start, op.end, op.set);
			break;
		case 'addRow': {
			const { at, count } = addRowAfter(p, paras);
			change = { part, at, removed: 0, inserted: Array(count).fill('') };
			break;
		}
		case 'deleteRow': {
			const { at, count } = deleteRow(p, paras);
			change = { part, at, removed: count, inserted: [] };
			break;
		}
	}
	zip.file(part, serializeXml(doc));
	return { data: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), change };
}

/** Set the text of one paragraph (`<part>#<index>`) of a .docx. */
export async function editDocxParagraph(
	data: Uint8Array,
	para: string,
	text: string
): Promise<Uint8Array> {
	const { part, index } = splitKey(para);
	const zip = await JSZip.loadAsync(data);
	const file = zip.file(part);
	if (!file) throw new Error(`No part ${part}`);
	const doc = parseXml(await file.async('string'));
	const p = listParagraphs(doc)[index];
	if (!p) throw new Error(`No paragraph ${para}`);
	editParagraph(doc, p, text);
	zip.file(part, serializeXml(doc));
	return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
