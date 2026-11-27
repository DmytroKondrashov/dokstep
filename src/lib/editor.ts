import type { DocPreview, Field, Mark, Step, Transform } from './types.ts';

export const uid = () => crypto.randomUUID().replaceAll('-', '').slice(0, 16);

export interface TextRange {
	docId: string;
	para: string;
	start: number;
	end: number;
}

const isWordChar = (ch: string | undefined) => !!ch && /[\p{L}\p{N}]/u.test(ch);

export function overlapsMark(marks: Mark[], r: TextRange): Mark | undefined {
	return marks.find(
		(m) => m.docId === r.docId && m.para === r.para && r.start < m.end && m.start < r.end
	);
}

/** Whole-word, unmarked occurrences of `text` in the step's documents. */
export function findOccurrences(
	step: Step,
	previews: Record<string, DocPreview>,
	text: string
): TextRange[] {
	const out: TextRange[] = [];
	if (!text.trim()) return out;
	for (const doc of step.docs) {
		const pv = previews[doc.id];
		if (!pv) continue;
		for (const [para, t] of Object.entries(pv.text)) {
			for (let i = t.indexOf(text); i !== -1; i = t.indexOf(text, i + text.length)) {
				const r = { docId: doc.id, para, start: i, end: i + text.length };
				if (isWordChar(t[i - 1]) || isWordChar(t[r.end])) continue;
				if (!overlapsMark(step.marks, r) && !overlapsMark(out as Mark[], r)) out.push(r);
			}
		}
	}
	return out;
}

export function addMarks(step: Step, ranges: TextRange[], fieldId: string, transform?: Transform) {
	for (const r of ranges) {
		if (overlapsMark(step.marks, r)) continue;
		step.marks.push({ id: uid(), ...r, fieldId, ...(transform ? { transform } : {}) });
	}
}

/** Remove a field everywhere: its marks (in any step) and defaults that point at it. */
export function removeField(steps: Step[], fieldId: string) {
	for (const s of steps) {
		s.fields = s.fields.filter((f) => f.id !== fieldId);
		s.marks = s.marks.filter((m) => m.fieldId !== fieldId);
		for (const f of s.fields) if (f.defaultFrom?.fieldId === fieldId) f.defaultFrom = null;
	}
}

export function removeStep(steps: Step[], index: number) {
	for (const f of [...steps[index].fields]) removeField(steps, f.id);
	steps.splice(index, 1);
}

export function removeDoc(step: Step, docId: string) {
	step.docs = step.docs.filter((d) => d.id !== docId);
	step.marks = step.marks.filter((m) => m.docId !== docId);
}

export interface FieldOption {
	field: Field;
	stepIndex: number;
	stepName: string;
}

/** Fields a mark in step `index` may use: the step's own, then earlier steps' (nearest first). */
export function availableFields(steps: Step[], index: number): FieldOption[] {
	const out: FieldOption[] = [];
	for (let i = index; i >= 0; i--)
		for (const field of steps[i].fields) out.push({ field, stepIndex: i, stepName: steps[i].name });
	return out;
}

export function fieldLocation(
	steps: Step[],
	fieldId: string
): { field: Field; stepIndex: number } | null {
	for (const [stepIndex, s] of steps.entries()) {
		const field = s.fields.find((f) => f.id === fieldId);
		if (field) return { field, stepIndex };
	}
	return null;
}

/** Fields of earlier steps that this step's marks use, with how many places. */
export function inheritedFields(steps: Step[], index: number): (FieldOption & { count: number })[] {
	const own = new Set(steps[index].fields.map((f) => f.id));
	const counts = new Map<string, number>();
	for (const m of steps[index].marks)
		if (!own.has(m.fieldId)) counts.set(m.fieldId, (counts.get(m.fieldId) ?? 0) + 1);
	const out: (FieldOption & { count: number })[] = [];
	for (const [id, count] of counts) {
		const loc = fieldLocation(steps, id);
		if (loc)
			out.push({
				field: loc.field,
				stepIndex: loc.stepIndex,
				stepName: steps[loc.stepIndex].name,
				count
			});
	}
	return out.sort((a, b) => a.stepIndex - b.stepIndex);
}

/** A short label for a new field from the selected text. */
export function suggestLabel(text: string): string {
	const t = text.replace(/\s+/g, ' ').trim();
	return t.length > 40 ? `${t.slice(0, 37)}…` : t;
}

/** A restored draft may point at documents that are gone from the server; drop those. */
export function dropMissingDocs<T extends { steps: Step[] }>(
	def: T,
	previews: Record<string, unknown>
): T {
	for (const s of def.steps) {
		const gone = s.docs.filter((d) => !previews[d.id]).map((d) => d.id);
		for (const id of gone) removeDoc(s, id);
	}
	return def;
}

/* ---------- editing a document's text ---------- */

/** One changed spot, in the old text's coordinates: `[start, end)` became `text`. */
export interface TextEdit {
	start: number;
	end: number;
	text: string;
}

/** Words, runs of spaces, single other characters: edits snap to these. */
const tokenize = (s: string) => s.match(/\s+|[\p{L}\p{N}'’ʼ]+|[^\s\p{L}\p{N}'’ʼ]/gu) ?? [];

export type Op = 'eq' | 'del' | 'ins';

/** Myers' shortest edit script between two lists (tokens, paragraphs…), in forward order. */
export function editScript(a: string[], b: string[]): Op[] {
	const n = a.length;
	const m = b.length;
	const max = n + m;
	const off = max + 1;
	const v = new Int32Array(2 * max + 3);
	const trace: Int32Array[] = [];
	search: for (let d = 0; d <= max; d++) {
		trace.push(v.slice());
		for (let k = -d; k <= d; k += 2) {
			let x =
				k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])
					? v[off + k + 1]
					: v[off + k - 1] + 1;
			let y = x - k;
			while (x < n && y < m && a[x] === b[y]) {
				x++;
				y++;
			}
			v[off + k] = x;
			if (x >= n && y >= m) break search;
		}
	}
	const ops: Op[] = [];
	let x = n;
	let y = m;
	for (let d = trace.length - 1; d >= 0; d--) {
		const t = trace[d];
		const k = x - y;
		const prevK = k === -d || (k !== d && t[off + k - 1] < t[off + k + 1]) ? k + 1 : k - 1;
		const prevX = t[off + prevK];
		const prevY = prevX - prevK;
		while (x > prevX && y > prevY) {
			ops.push('eq');
			x--;
			y--;
		}
		if (d > 0) ops.push(x === prevX ? 'ins' : 'del');
		x = prevX;
		y = prevY;
	}
	return ops.reverse();
}

/**
 * The changed spots between two texts, word by word, left to right — so separate edits
 * in one paragraph stay separate and the text between them (and its marks) is untouched.
 */
export function textEdits(before: string, after: string): TextEdit[] {
	if (before === after) return [];
	const a = tokenize(before);
	const b = tokenize(after);
	const edits: TextEdit[] = [];
	let ai = 0;
	let bi = 0;
	let aPos = 0;
	let open: { start: number; text: string } | null = null;
	let end = 0;
	for (const op of editScript(a, b)) {
		if (op === 'eq') {
			if (open) edits.push({ start: open.start, end, text: open.text });
			open = null;
			aPos += a[ai++].length;
			bi++;
			continue;
		}
		open ??= { start: aPos, text: '' };
		if (op === 'del') {
			aPos += a[ai++].length;
		} else {
			open.text += b[bi++];
		}
		end = aPos;
	}
	if (open) edits.push({ start: open.start, end, text: open.text });
	return edits;
}

/**
 * Move a document's marks after its paragraph `para` changed. Per edit: marks after it
 * shift, an edit inside a mark resizes it, a mark an edit only partly covers is dropped.
 */
export function shiftMarks(
	marks: Mark[],
	docId: string,
	para: string,
	edits: TextEdit[]
): { marks: Mark[]; dropped: number } {
	let dropped = 0;
	let out = marks;
	// right to left: each edit's coordinates are still those of the old text
	for (const e of [...edits].sort((x, y) => y.start - x.start)) {
		const delta = e.text.length - (e.end - e.start);
		const next: Mark[] = [];
		for (const m of out) {
			if (m.docId !== docId || m.para !== para || m.end <= e.start) next.push(m);
			else if (m.start >= e.end) next.push({ ...m, start: m.start + delta, end: m.end + delta });
			else if (m.start <= e.start && e.end <= m.end && m.end + delta > m.start)
				next.push({ ...m, end: m.end + delta });
			else dropped++;
		}
		out = next;
	}
	return { marks: out, dropped };
}

/** Apply edits (old-text coordinates) to a string. */
export function applyEdits(text: string, edits: TextEdit[]): string {
	let out = text;
	for (const e of [...edits].sort((x, y) => y.start - x.start))
		out = out.slice(0, e.start) + e.text + out.slice(e.end);
	return out;
}

/* ---------- changing a document's paragraphs ---------- */

/** Paragraph key ↔ (part, index) — mirrors the server's paragraphKey/splitKey. */
export function keyParts(key: string): { part: string; index: number } {
	const i = key.lastIndexOf('#');
	return { part: key.slice(0, i), index: Number(key.slice(i + 1)) };
}
export const keyOf = (part: string, index: number) => `${part}#${index}`;

/**
 * How an operation changed a part's paragraph list: paragraphs `[at, at + removed)` became
 * `inserted` (their texts, in order). The server checks the result against it; marks are
 * renumbered from it.
 */
export interface ParaChange {
	part: string;
	at: number;
	removed: number;
	inserted: string[];
}

export function applyParaChange(texts: string[], c: ParaChange): string[] {
	return [...texts.slice(0, c.at), ...c.inserted, ...texts.slice(c.at + c.removed)];
}

/**
 * Renumber a document's marks after a paragraph change. Marks below the change move by the
 * difference in paragraph count; marks inside the changed paragraphs go through `touched`
 * (return the mark, re-addressed, or null to drop it).
 */
export function remapMarks(
	marks: Mark[],
	docId: string,
	c: ParaChange,
	touched: (m: Mark, index: number) => Mark | null = () => null
): { marks: Mark[]; dropped: number } {
	const delta = c.inserted.length - c.removed;
	let dropped = 0;
	const out: Mark[] = [];
	for (const m of marks) {
		const { part, index } = keyParts(m.para);
		if (m.docId !== docId || part !== c.part || index < c.at) out.push(m);
		else if (index >= c.at + c.removed) out.push({ ...m, para: keyOf(part, index + delta) });
		else {
			const t = touched(m, index);
			if (t) out.push(t);
			else dropped++;
		}
	}
	return { marks: out, dropped };
}

/** Paragraph `at` was split at character `pos` into `at` and `at + 1`. */
export const splitTouched =
	(part: string, at: number, pos: number) =>
	(m: Mark): Mark | null => {
		if (m.end <= pos) return m;
		if (m.start >= pos)
			return { ...m, para: keyOf(part, at + 1), start: m.start - pos, end: m.end - pos };
		return null; // the split cuts through the marked text
	};

/** Paragraphs `at` and `at + 1` were joined; the first was `firstLength` characters long. */
export const mergeTouched =
	(part: string, at: number, firstLength: number) =>
	(m: Mark, index: number): Mark =>
		index === at
			? m
			: { ...m, para: keyOf(part, at), start: m.start + firstLength, end: m.end + firstLength };

/* ---------- moving marks to a new version of a document ---------- */

/** Paragraph texts of one part, in order. */
export function partTexts(preview: DocPreview, part: string): string[] {
	const out: string[] = [];
	for (const [key, text] of Object.entries(preview.text)) {
		const k = keyParts(key);
		if (k.part === part) out[k.index] = text;
	}
	return Array.from(out, (t) => t ?? '');
}

const partsOf = (preview: DocPreview) => [
	...new Set(Object.keys(preview.text).map((k) => keyParts(k).part))
];

/**
 * Carry a document's marks over to a new version of it (the file was replaced): paragraphs
 * are lined up with a diff; marks in unchanged paragraphs keep their place, marks in changed
 * ones follow the word-level edits, and the rest are looked up by their text and
 * surroundings. Marks that cannot be placed are dropped and counted.
 */
export function relocateMarks(
	marks: Mark[],
	oldPv: DocPreview,
	newPv: DocPreview,
	newDocId: string
): { marks: Mark[]; lost: number } {
	const placed: Mark[] = [];
	const pending: Mark[] = [];
	const free = (r: { para: string; start: number; end: number }) =>
		!placed.some((m) => m.para === r.para && r.start < m.end && m.start < r.end);

	for (const part of partsOf(oldPv)) {
		const mine = marks.filter((m) => keyParts(m.para).part === part);
		if (!mine.length) continue;
		const a = partTexts(oldPv, part);
		const b = partTexts(newPv, part);
		// old paragraph index → new paragraph index (+ word edits when the text changed)
		const map = new Map<number, { to: number; edits: TextEdit[] }>();
		let ai = 0;
		let bi = 0;
		let dels: number[] = [];
		let inss: number[] = [];
		const flush = () => {
			for (let k = 0; k < Math.min(dels.length, inss.length); k++)
				map.set(dels[k], { to: inss[k], edits: textEdits(a[dels[k]], b[inss[k]]) });
			dels = [];
			inss = [];
		};
		for (const op of editScript(a, b)) {
			if (op === 'eq') {
				flush();
				map.set(ai++, { to: bi++, edits: [] });
			} else if (op === 'del') dels.push(ai++);
			else inss.push(bi++);
		}
		flush();
		for (const m of mine) {
			const target = map.get(keyParts(m.para).index);
			if (!target) {
				pending.push(m);
				continue;
			}
			const moved = shiftMarks([m], m.docId, m.para, target.edits).marks[0];
			const next = moved && { ...moved, docId: newDocId, para: keyOf(part, target.to) };
			// the text must still be the same words, else look it up instead
			const want = oldPv.text[m.para]?.slice(m.start, m.end);
			if (next && newPv.text[next.para]?.slice(next.start, next.end) === want && free(next))
				placed.push(next);
			else pending.push(m);
		}
	}

	let lost = 0;
	for (const m of pending) {
		const text = oldPv.text[m.para]?.slice(m.start, m.end) ?? '';
		const before = oldPv.text[m.para]?.slice(Math.max(0, m.start - 20), m.start) ?? '';
		let best: Mark | null = null;
		let bestScore = -1;
		for (const [para, t] of Object.entries(newPv.text)) {
			for (let i = text ? t.indexOf(text) : -1; i !== -1; i = t.indexOf(text, i + 1)) {
				const cand = { ...m, docId: newDocId, para, start: i, end: i + text.length };
				if (!free(cand)) continue;
				// longest common ending of the 20 characters before it
				const ctx = t.slice(Math.max(0, i - 20), i);
				let score = 0;
				while (
					score < Math.min(ctx.length, before.length) &&
					ctx[ctx.length - 1 - score] === before[before.length - 1 - score]
				)
					score++;
				if (score > bestScore) {
					best = cand;
					bestScore = score;
				}
			}
		}
		if (best) placed.push(best);
		else lost++;
	}
	return { marks: placed, lost };
}
