import JSZip from 'jszip';
import { cleanLink } from '#lib/directory.js';
import { cleanTransform } from '#lib/transform.js';
import type { DocFormat, DocPreview, Field, Step, StepDoc, Transform } from '#lib/types.js';
import {
	addDocument,
	createRun,
	createWorkflow,
	getDocumentData,
	getWorkflow,
	listRuns,
	listWorkflows,
	newId,
	saveRun,
	saveWorkflow,
	transaction
} from './db.ts';
import { type Lang, translate } from '#lib/i18n/translate.js';
import { UserError } from './docx/edit.ts';
import { FORMATS, documentPreview, formatOf } from './documents.ts';

/**
 * Exchange files (`.dokstep`): a zip with `manifest.json` (processes, steps, fields, marks,
 * optionally cases) and the original example files under `documents/`. Previews are not
 * shipped — the importer reads every file again, so a package can never smuggle in a
 * preview that does not match its document.
 */

export const PACKAGE_FORMAT = 'dokstep';
export const PACKAGE_VERSION = 1;
export const PACKAGE_EXT = '.dokstep';

/** Unpacked size limit, so a crafted archive cannot exhaust memory. */
const MAX_UNPACKED = 300 * 1024 * 1024;

interface ManifestDocument {
	id: string;
	name: string;
	file: string;
}
interface ManifestWorkflow {
	name: string;
	description: string;
	steps: Step[];
	documents: ManifestDocument[];
	runs?: { name: string; values: Record<string, string> }[];
}
interface Manifest {
	format: string;
	version: number;
	exportedAt: string;
	workflows: ManifestWorkflow[];
}

/* ---------- export ---------- */

/** Package the given processes (all when `ids` is empty); cases only when asked. */
export async function exportWorkflows(ids: string[], withRuns: boolean): Promise<Uint8Array> {
	const chosen = ids.length ? ids : listWorkflows().map((w) => w.id);
	const zip = new JSZip();
	const manifest: Manifest = {
		format: PACKAGE_FORMAT,
		version: PACKAGE_VERSION,
		exportedAt: new Date().toISOString(),
		workflows: []
	};
	for (const id of chosen) {
		const wf = getWorkflow(id);
		if (!wf) throw new UserError('err.workflowNotFound');
		const documents: ManifestDocument[] = [];
		for (const d of wf.steps.flatMap((s) => s.docs)) {
			const stored = getDocumentData(d.id);
			if (!stored) continue;
			const file = `documents/${d.id}${FORMATS[d.format ?? 'docx'].ext}`;
			zip.file(file, stored.data);
			documents.push({ id: d.id, name: stored.name, file });
		}
		manifest.workflows.push({
			name: wf.name,
			description: wf.description,
			steps: wf.steps,
			documents,
			...(withRuns ? { runs: listRuns(id).map((r) => ({ name: r.name, values: r.values })) } : {})
		});
	}
	zip.file('manifest.json', JSON.stringify(manifest, null, '\t'));
	return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/* ---------- import ---------- */

const str = (v: unknown, max = 10_000) => (typeof v === 'string' ? v.slice(0, max) : '');
const int = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> =>
	v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

function cleanT(v: unknown): Transform | undefined {
	const t = obj(v);
	const one = <T extends string>(x: unknown, allowed: readonly T[]) =>
		allowed.includes(x as T) ? (x as T) : undefined;
	const g = obj(t.byGender);
	return cleanTransform({
		byGender: { m: str(g.m, 200), f: str(g.f, 200), x: str(g.x, 200) },
		addDays:
			typeof t.addDays === 'number' && Number.isFinite(t.addDays)
				? Math.trunc(t.addDays)
				: undefined,
		dateFormat: one(t.dateFormat, ['short', 'long', 'quoted', 'iso', 'longEn', 'usEn'] as const),
		words: one(t.words, ['en', 'uk'] as const),
		currency: one(t.currency, ['UAH', 'USD', 'EUR', 'GBP'] as const),
		case: one(t.case, ['nom', 'gen', 'dat', 'acc', 'ins', 'loc', 'voc'] as const),
		declineAs: one(t.declineAs, ['name', 'rank', 'appointment'] as const),
		nameFormat: one(t.nameFormat, [
			'full',
			'surnameFull',
			'givenSurname',
			'initialsSurname',
			'surnameInitials',
			'surname',
			'givenFamily',
			'initialFamily',
			'familyCommaGiven',
			'family'
		] as const),
		possessive: t.possessive === true ? true : undefined,
		letter: one(t.letter, ['upper', 'lower', 'capitalize'] as const)
	});
}

/**
 * Rebuild a process definition from untrusted JSON: only known keys and types survive;
 * documents get their new ids; marks must point at an existing field and at a real place
 * in the (re-read) document, else they are dropped and counted.
 */
function cleanSteps(
	lang: Lang,
	raw: unknown,
	docIds: Map<string, { id: string; format: DocFormat; preview: DocPreview }>
): { steps: Step[]; droppedMarks: number } {
	const rawSteps = arr(raw).slice(0, 200).map(obj);
	const steps: Step[] = rawSteps.map((s) => {
		const docs: StepDoc[] = arr(s.docs).flatMap((rd) => {
			const d = obj(rd);
			const target = docIds.get(str(d.id));
			if (!target) return [];
			const name = str(d.name, 300) || translate(lang, 'default.document');
			return [
				{ id: target.id, name, format: target.format, outputName: str(d.outputName, 300) || name }
			];
		});
		const fields: Field[] = arr(s.fields)
			.slice(0, 1000)
			.flatMap((rf) => {
				const f = obj(rf);
				const id = str(f.id, 64);
				if (!id) return [];
				const from = obj(f.defaultFrom);
				const fromId = str(from.fieldId, 64);
				return [
					{
						id,
						label: str(f.label, 300) || translate(lang, 'default.field'),
						...(['date', 'number', 'gender'].includes(f.kind as string)
							? { kind: f.kind as 'date' | 'number' | 'gender' }
							: {}),
						...(f.required === true ? { required: true } : {}),
						...(f.autoNumber === true ? { autoNumber: true } : {}),
						...(cleanLink(f.directory) ? { directory: cleanLink(f.directory) } : {}),
						example: str(f.example),
						...(f.multiline === true ? { multiline: true } : {}),
						defaultFrom: fromId ? { fieldId: fromId, transform: cleanT(from.transform) } : null
					}
				];
			});
		return {
			id: str(s.id, 64) || newId(),
			name: str(s.name, 300) || translate(lang, 'default.step'),
			docs,
			fields,
			marks: []
		};
	});

	const fieldIds = new Set(steps.flatMap((s) => s.fields.map((f) => f.id)));
	for (const s of steps)
		for (const f of s.fields)
			if (f.defaultFrom && !fieldIds.has(f.defaultFrom.fieldId)) f.defaultFrom = null;

	let droppedMarks = 0;
	steps.forEach((s, si) => {
		const own = new Set(s.docs.map((d) => d.id));
		for (const rm of arr(rawSteps[si].marks)) {
			const m = obj(rm);
			const doc = docIds.get(str(m.docId));
			const para = str(m.para, 300);
			const start = int(m.start);
			const end = int(m.end);
			const fieldId = str(m.fieldId, 64);
			const text = doc && own.has(doc.id) ? doc.preview.text[para] : undefined;
			// must be a real, non-overlapping place in one of this step's documents
			if (
				!doc ||
				text === undefined ||
				start === null ||
				end === null ||
				start >= end ||
				end > text.length ||
				!fieldIds.has(fieldId) ||
				s.marks.some((x) => x.docId === doc.id && x.para === para && start < x.end && x.start < end)
			) {
				droppedMarks++;
				continue;
			}
			const t = cleanT(m.transform);
			s.marks.push({
				id: newId(),
				docId: doc.id,
				para,
				start,
				end,
				fieldId,
				...(t ? { transform: t } : {})
			});
		}
	});
	return { steps, droppedMarks };
}

export interface ImportResult {
	workflows: { id: string; name: string }[];
	runs: number;
	/** Marks that pointed nowhere valid and were left out. */
	droppedMarks: number;
}

/** Read a `.dokstep` package and add its processes (always as new ones). All or nothing. */
export async function importPackage(data: Uint8Array, lang: Lang = 'uk'): Promise<ImportResult> {
	let zip: JSZip;
	try {
		zip = await JSZip.loadAsync(data);
	} catch {
		throw new UserError('err.notExport');
	}
	const unpacked = Object.values(zip.files).reduce(
		(n, f) =>
			n +
			((f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0),
		0
	);
	if (unpacked > MAX_UNPACKED) throw new UserError('err.tooLarge');

	const mf = zip.file('manifest.json');
	if (!mf) throw new UserError('err.notExport');
	let manifest: Record<string, unknown>;
	try {
		manifest = obj(JSON.parse(await mf.async('string')));
	} catch {
		throw new UserError('err.exportDamaged');
	}
	if (manifest.format !== PACKAGE_FORMAT) throw new UserError('err.notExport');
	if (typeof manifest.version !== 'number' || manifest.version > PACKAGE_VERSION)
		throw new UserError('err.newerVersion');

	// read and check everything first; the database is touched only when all of it is valid
	const prepared: {
		name: string;
		description: string;
		docs: { id: string; name: string; data: Uint8Array; preview: DocPreview }[];
		steps: Step[];
		runs: { name: string; values: Record<string, string> }[];
	}[] = [];
	let droppedMarks = 0;
	const rawWorkflows = arr(manifest.workflows);
	if (!rawWorkflows.length) throw new UserError('err.noWorkflows');
	for (const rw of rawWorkflows) {
		const w = obj(rw);
		const name = str(w.name, 300) || translate(lang, 'default.workflow');
		const docIds = new Map<string, { id: string; format: DocFormat; preview: DocPreview }>();
		const docs: (typeof prepared)[number]['docs'] = [];
		for (const rd of arr(w.documents)) {
			const d = obj(rd);
			const file = zip.file(str(d.file, 500));
			const docName = str(d.name, 300);
			const format = formatOf(docName) ?? formatOf(str(d.file, 500));
			if (!file || !format) throw new UserError('err.missingSample', { name });
			const bytes = await file.async('uint8array');
			let preview: DocPreview;
			try {
				preview = await documentPreview(format, bytes);
			} catch {
				throw new UserError('err.damagedSample', { name, doc: docName });
			}
			const id = newId();
			docIds.set(str(d.id, 64), { id, format, preview });
			docs.push({
				id,
				name: docName || `${translate(lang, 'default.document')}${FORMATS[format].ext}`,
				data: bytes,
				preview
			});
		}
		const cleaned = cleanSteps(lang, w.steps, docIds);
		droppedMarks += cleaned.droppedMarks;
		const fieldIds = new Set(cleaned.steps.flatMap((s) => s.fields.map((f) => f.id)));
		const runs = arr(w.runs).map((rr) => {
			const r = obj(rr);
			const values = Object.fromEntries(
				Object.entries(obj(r.values)).filter(([k, v]) => fieldIds.has(k) && typeof v === 'string')
			) as Record<string, string>;
			return { name: str(r.name, 300) || name, values };
		});
		prepared.push({
			name,
			description: str(w.description, 2000),
			docs,
			steps: cleaned.steps,
			runs
		});
	}

	const taken = new Set(listWorkflows().map((w) => w.name));
	const uniqueName = (n: string) => {
		let out = n;
		for (let i = 2; taken.has(out); i++) out = `${n} (${i})`;
		taken.add(out);
		return out;
	};

	return transaction(() => {
		const result: ImportResult = { workflows: [], runs: 0, droppedMarks };
		for (const p of prepared) {
			const wf = createWorkflow(uniqueName(p.name), p.description, { steps: [] });
			// keep the ids prepared above: marks and steps already refer to them
			for (const d of p.docs) addDocument(wf.id, d.name, d.data, d.preview, d.id);
			saveWorkflow(wf.id, { name: wf.name, description: wf.description, steps: p.steps }, 0);
			for (const r of p.runs) {
				const run = createRun(wf.id, r.name);
				saveRun(run.id, r.name, r.values, 0);
				result.runs++;
			}
			result.workflows.push({ id: wf.id, name: wf.name });
		}
		return result;
	});
}
