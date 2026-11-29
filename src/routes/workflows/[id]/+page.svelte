<script lang="ts">
	import { beforeNavigate } from '$app/navigation';
	import { onMount, untrack } from 'svelte';
	import { Autosave, guardPage } from '#lib/autosave.svelte.js';
	import { api, debounce } from '#lib/api.js';
	import AppHeader from '#lib/components/AppHeader.svelte';
	import DocPreview, {
		type HighlightRange,
		type MarginNote,
		type SelectionInfo
	} from '#lib/components/DocPreview.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import SaveStatus from '#lib/components/SaveStatus.svelte';
	import MarkPopover from '#lib/components/MarkPopover.svelte';
	import TransformEditor from '#lib/components/TransformEditor.svelte';
	import TransformPreview from '#lib/components/TransformPreview.svelte';
	import {
		type TextRange,
		addMarks,
		dropMissingDocs,
		availableFields,
		fieldLocation,
		findOccurrences,
		inheritedFields,
		keyParts,
		overlapsMark,
		removeDoc,
		removeField,
		removeStep,
		uid
	} from '#lib/editor.js';
	import { useI18n } from '#lib/i18n/index.js';
	import { attrKey, isAttrOf } from '#lib/directory.js';
	import { guessKind } from '#lib/fieldKind.js';
	import { conversionHint } from '#lib/fileFormats.js';
	import { describeTransform, parseGender } from '#lib/transform.js';
	import type {
		DocFormat,
		Field,
		DocPreview as Preview,
		PreviewBlock,
		PreviewParagraph,
		PreviewRun,
		RunFormat,
		Mark,
		Step,
		StepDoc,
		Suggestion,
		Transform
	} from '#lib/types.js';
	import { ENTRY_ATTRS, type EntryAttr, type EntryKind } from '#lib/types.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const { t } = useI18n();

	type Def = { name: string; description: string; steps: Step[] };

	// The editor owns a copy of the definition. Every change is kept in the browser at once
	// and saved to the server in the background (see Autosave).
	const save = new Autosave<Def>({
		key: `dokstep:workflow:${untrack(() => data.workflow.id)}`,
		base: untrack(() => data.workflow.updatedAt),
		delay: 600,
		send: async (def, o) =>
			(
				await api<{ updatedAt: string }>(
					`/api/workflows/${untrack(() => data.workflow.id)}`,
					'PUT',
					{ ...def, rev: o.rev },
					{ keepalive: o.keepalive }
				)
			).updatedAt
	});
	/** Edits from this browser the server never got (closed tab, server down) come back. */
	const draft = save.restore();
	const wf = $state<Def>(
		untrack(() =>
			draft
				? dropMissingDocs(draft, data.previews)
				: {
						name: data.workflow.name,
						description: data.workflow.description,
						steps: data.workflow.steps
					}
		)
	);
	let previews = $state.raw<Record<string, Preview>>(untrack(() => data.previews));
	const workflowId = untrack(() => data.workflow.id);

	let stepIndex = $state(0);
	let docId = $state<string | null>(null);
	const step = $derived(wf.steps[stepIndex]);
	const doc = $derived<StepDoc | undefined>(
		step?.docs.find((d) => d.id === docId) ?? step?.docs[0]
	);

	/* ---------- autosave ---------- */
	let loaded = false;
	$effect(() => {
		const snap = $state.snapshot(wf);
		// the first run only subscribes — unless a restored draft still has to reach the server
		if (!loaded) {
			loaded = true;
			if (!draft) return;
		}
		save.change(snap);
	});
	guardPage(save);
	beforeNavigate(() => {
		save.flush();
	});
	onMount(() => {
		if (draft) say(t('ed.restoredDraft'));
	});

	/* ---------- suggestions ---------- */
	let suggestions = $state<Suggestion[]>([]);
	const loadSuggestions = debounce(async (steps: unknown, stepId: string) => {
		try {
			const s = await api<Suggestion[]>(`/api/workflows/${workflowId}/suggest`, 'POST', {
				steps,
				stepId
			});
			if (step?.id === stepId) suggestions = s;
		} catch {
			suggestions = [];
		}
	}, 700);
	$effect(() => {
		const snap = $state.snapshot(wf.steps);
		void previews; // an edited document text can bring new suggestions
		const id = step?.id;
		if (id) loadSuggestions(snap, id);
	});

	/* ---------- messages ---------- */
	let toast = $state('');
	let toastAction = $state<{ label: string; run: () => void } | null>(null);
	let toastTimer: ReturnType<typeof setTimeout>;
	function say(msg: string, action: { label: string; run: () => void } | null = null) {
		toast = msg;
		toastAction = action;
		clearTimeout(toastTimer);
		toastTimer = setTimeout(() => (toast = ''), action ? 8000 : 3500);
	}

	/* ---------- editing a document's text ---------- */
	let editMode = $state(false);
	let editingKey = $state<string | null>(null);
	let editText = $state('');
	let editBusy = $state(false);
	let editError = $state('');
	let undoable = $state<string[]>(untrack(() => data.undoable));

	type EditResult = { preview: Preview; marks: Mark[]; dropped?: number; canUndo: boolean };

	/** A paragraph being typed survives a reload / closed tab (until saved or cancelled). */
	const editKey = (id: string) => `dokstep:paraedit:${id}`;
	function keepEdit() {
		if (!doc || !editingKey) return;
		try {
			const before = previews[doc.id]?.text[editingKey];
			localStorage.setItem(
				editKey(doc.id),
				JSON.stringify({ para: editingKey, before, text: editText })
			);
		} catch {}
	}
	function dropEdit(id: string) {
		try {
			localStorage.removeItem(editKey(id));
		} catch {}
	}
	onMount(() => {
		for (const [si, s] of wf.steps.entries())
			for (const d of s.docs) {
				let saved: { para: string; before: string; text: string } | null = null;
				try {
					saved = JSON.parse(localStorage.getItem(editKey(d.id)) ?? 'null');
				} catch {}
				if (!saved) continue;
				// only if the document still reads as it did when the edit began
				if (previews[d.id]?.text[saved.para] !== saved.before) {
					dropEdit(d.id);
					continue;
				}
				selectStep(si);
				docId = d.id;
				editMode = true;
				editingKey = saved.para;
				editText = saved.text;
				say(t('ed.restoredParagraph'));
				return;
			}
	});

	let editCursor = $state<number | null>(null);
	function startEdit(key: string, at: number | null = null) {
		if (!doc) return;
		editingKey = key;
		editCursor = at;
		editText = previews[doc.id]?.text[key] ?? '';
		formatSel = null;
		editError = '';
		popover = null;
	}

	async function onparaclick(key: string) {
		if (editBusy || key === editingKey) return;
		if (editingKey && doc && editText !== previews[doc.id]?.text[editingKey]) {
			if (!(await saveEdit())) return;
		}
		startEdit(key);
	}

	function cancelEdit() {
		if (doc) dropEdit(doc.id);
		editingKey = null;
		editError = '';
	}

	/** Put the server's version of a document (text + its marks) into the editor. */
	function applyEdit(id: string, r: EditResult) {
		previews = { ...previews, [id]: r.preview };
		for (const s of wf.steps)
			if (s.docs.some((d) => d.id === id))
				s.marks = [...s.marks.filter((m) => m.docId !== id), ...r.marks];
		undoable = r.canUndo ? [...new Set([...undoable, id])] : undoable.filter((x) => x !== id);
	}

	type DocAction =
		| { action: 'edit' | 'delete' | 'addRow' | 'deleteRow'; para: string; text?: string }
		| { action: 'split'; para: string; text?: string; at: number }
		| { action: 'merge'; para: string; text?: string; with: 'prev' | 'next' }
		| { action: 'format'; para: string; start: number; end: number; set: RunFormat };

	const done = (action: DocAction['action']) => t(`ed.done.${action}`);

	/**
	 * Run a change of the open document on the server (it stores the document and the moved
	 * marks together), then show the result and, if the server says so, keep editing there.
	 * Resolves false when it could not be applied (the typed text stays in the editor).
	 */
	async function runDocAction(body: DocAction, quiet = false): Promise<boolean> {
		if (!doc) return false;
		const id = doc.id;
		editBusy = true;
		editError = '';
		try {
			// the server moves marks in its copy of the step: it must have ours first
			await save.flush();
			if (save.pending) throw new Error(t('ed.serverDownText'));
			const r = await api<EditResult & { focus?: { para: string; at: number } | null }>(
				`/api/workflows/${workflowId}/documents/${id}`,
				'POST',
				body
			);
			applyEdit(id, r);
			dropEdit(id);
			if (r.focus && body.action !== 'format') startEdit(r.focus.para, r.focus.at);
			else if (body.action !== 'format') editingKey = null;
			if (!quiet || r.dropped)
				say(
					r.dropped
						? t('ed.droppedMarks', { done: done(body.action), n: r.dropped })
						: done(body.action),
					{ label: t('ed.undo'), run: () => undoEdit(id) }
				);
			return true;
		} catch (e) {
			const msg = (e as Error).message;
			if (editingKey) editError = msg;
			else say(msg);
			return false;
		} finally {
			editBusy = false;
		}
	}

	/** Save the paragraph being edited. Resolves false when it could not be saved. */
	async function saveEdit(): Promise<boolean> {
		if (!doc || !editingKey) return true;
		if (editText === previews[doc.id]?.text[editingKey]) {
			cancelEdit();
			return true;
		}
		return runDocAction({ action: 'edit', para: editingKey, text: editText });
	}

	async function undoEdit(id: string) {
		try {
			await save.flush();
			const r = await api<EditResult>(`/api/workflows/${workflowId}/documents/${id}`, 'POST', {
				action: 'undo'
			});
			applyEdit(id, r);
			if (editingKey && doc?.id === id) cancelEdit();
			say(t('ed.undone'));
		} catch (e) {
			say((e as Error).message);
		}
	}

	/** Word-processor keys: Enter splits, Backspace/Delete at the edge join paragraphs. */
	function onEditKey(e: KeyboardEvent) {
		const el = e.currentTarget as HTMLTextAreaElement;
		const para = editingKey;
		if (!para || editBusy) return;
		const { selectionStart: a, selectionEnd: b, value } = el;
		if (e.key === 'Escape') {
			e.preventDefault();
			cancelEdit();
		} else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
			e.preventDefault();
			saveEdit();
		} else if (e.key === 'Enter' && (!e.shiftKey || doc?.format === 'txt')) {
			e.preventDefault();
			// a selection is replaced by the break, like in Word
			runDocAction(
				{ action: 'split', para, text: value.slice(0, a) + value.slice(b), at: a },
				true
			);
		} else if (e.key === 'Backspace' && a === 0 && b === 0 && keyParts(para).index > 0) {
			e.preventDefault();
			runDocAction({ action: 'merge', para, text: value, with: 'prev' }, true);
		} else if (e.key === 'Delete' && a === value.length && b === value.length) {
			e.preventDefault();
			runDocAction({ action: 'merge', para, text: value, with: 'next' }, true);
		}
	}

	/** Grow the textarea with its content; focus it at the requested place. */
	function autosize(el: HTMLTextAreaElement) {
		const grow = () => {
			el.style.height = 'auto';
			el.style.height = `${el.scrollHeight}px`;
		};
		grow();
		el.focus();
		const at = Math.min(editCursor ?? el.value.length, el.value.length);
		el.setSelectionRange(at, at);
		el.addEventListener('input', grow);
		return { destroy: () => el.removeEventListener('input', grow) };
	}

	/** Paragraph keys inside tables of the open document (they get row buttons). */
	const tableKeys = $derived.by(() => {
		const keys = new Set<string>();
		const walk = (blocks: PreviewBlock[], inTable: boolean) => {
			for (const b of blocks)
				if (b.t === 'p') {
					if (inTable) keys.add(b.key);
				} else for (const row of b.rows) for (const c of row) walk(c.blocks, true);
		};
		const pv = doc ? previews[doc.id] : undefined;
		for (const part of pv?.parts ?? []) walk(part.blocks, false);
		return keys;
	});

	/* ---------- formatting a selection (edit mode, .docx) ---------- */
	let formatSel = $state<{ para: string; start: number; end: number; rect: DOMRect } | null>(null);

	/** Bold / italic / underline / size of the selected characters, from the preview. */
	const selFormat = $derived.by(() => {
		if (!formatSel || !doc) return null;
		const pv = previews[doc.id];
		const p = findParagraph(pv?.parts.flatMap((x) => x.blocks) ?? [], formatSel.para);
		if (!p) return null;
		const runs: PreviewRun[] = [];
		let pos = 0;
		for (const r of p.runs) {
			if (pos < formatSel.end && pos + r.text.length > formatSel.start) runs.push(r);
			pos += r.text.length;
		}
		const sizes = [...new Set(runs.map((r) => r.sz ?? 0))];
		return {
			b: runs.every((r) => r.b),
			i: runs.every((r) => r.i),
			u: runs.every((r) => r.u),
			sz: sizes.length === 1 && sizes[0] ? sizes[0] : null
		};
	});

	function findParagraph(blocks: PreviewBlock[], key: string): PreviewParagraph | null {
		for (const b of blocks) {
			if (b.t === 'p') {
				if (b.key === key) return b;
			} else
				for (const row of b.rows)
					for (const c of row) {
						const f = findParagraph(c.blocks, key);
						if (f) return f;
					}
		}
		return null;
	}

	async function applyFormat(set: RunFormat) {
		if (!formatSel) return;
		if (editingKey && !(await saveEdit())) return;
		await runDocAction(
			{ action: 'format', para: formatSel.para, start: formatSel.start, end: formatSel.end, set },
			true
		);
	}

	const SIZES = [8, 9, 10, 10.5, 11, 12, 13, 14, 16, 18, 20, 24, 28];

	/* ---------- replacing the file ---------- */
	let replacing = $state(false);
	async function replaceFile(file: File | undefined) {
		if (!file || !doc) return;
		const hint = conversionHint(file.name);
		if (hint) {
			fileProblems = [t('conv.file', { name: file.name, hint: t(hint) })];
			return;
		}
		const id = doc.id;
		replacing = true;
		try {
			await save.flush();
			if (save.pending) throw new Error(t('ed.serverDown'));
			const fd = new FormData();
			fd.append('file', file);
			const r = await api<EditResult>(
				`/api/workflows/${workflowId}/documents/${id}/replace`,
				'POST',
				fd
			);
			editingKey = null;
			applyEdit(id, r);
			say(
				r.dropped
					? t('ed.replacedLost', { n: r.marks.length, lost: r.dropped })
					: t('ed.replaced', { n: r.marks.length }),
				{ label: t('ed.undo'), run: () => undoEdit(id) }
			);
		} catch (e) {
			say((e as Error).message);
		} finally {
			replacing = false;
		}
	}

	const marksIn = (key: string) =>
		doc ? step.marks.filter((m) => m.docId === doc.id && m.para === key).length : 0;

	/* ---------- steps ---------- */
	function selectStep(i: number) {
		stepIndex = i;
		docId = null;
		editingKey = null;
		popover = null;
		activeField = null;
		suggestions = [];
	}
	function addStep() {
		wf.steps.push({
			id: uid(),
			name: t('ed.newStepName', { n: wf.steps.length + 1 }),
			docs: [],
			fields: [],
			marks: []
		});
		selectStep(wf.steps.length - 1);
	}
	function moveStep(i: number, d: -1 | 1) {
		const j = i + d;
		if (j < 0 || j >= wf.steps.length) return;
		[wf.steps[i], wf.steps[j]] = [wf.steps[j], wf.steps[i]];
		if (stepIndex === i) stepIndex = j;
		else if (stepIndex === j) stepIndex = i;
	}
	function deleteStep(i: number) {
		const s = wf.steps[i];
		if (!confirm(t('ed.confirmDeleteStep', { name: s.name }))) return;
		removeStep(wf.steps, i);
		selectStep(Math.max(0, Math.min(stepIndex, wf.steps.length - 1)));
	}

	/* ---------- documents ---------- */
	let uploading = $state(false);
	let dragOver = $state(false);
	/** Files that could not be added, each with how to convert it (stays until closed). */
	let fileProblems = $state<string[]>([]);

	async function upload(files: FileList | File[] | null) {
		const all = [...(files ?? [])];
		const list = all.filter((f) => !conversionHint(f.name));
		fileProblems = all
			.filter((f) => conversionHint(f.name))
			.map((f) => t('conv.file', { name: f.name, hint: t(conversionHint(f.name)!) }));
		if (!list.length) return;
		const fd = new FormData();
		for (const f of list) fd.append('files', f);
		uploading = true;
		try {
			const res = await api<{ id: string; name: string; format: DocFormat; preview: Preview }[]>(
				`/api/workflows/${workflowId}/documents`,
				'POST',
				fd
			);
			previews = { ...previews, ...Object.fromEntries(res.map((r) => [r.id, r.preview])) };
			for (const r of res) {
				step.docs.push({ id: r.id, name: r.name, format: r.format, outputName: r.name });
			}
			docId = res[res.length - 1]?.id ?? docId;
		} catch (e) {
			fileProblems = [...fileProblems, (e as Error).message];
		} finally {
			uploading = false;
		}
	}
	function deleteDoc(d: StepDoc) {
		const n = step.marks.filter((m) => m.docId === d.id).length;
		if (
			!confirm(
				n
					? t('ed.confirmDeleteDocMarks', { name: d.name, n })
					: t('ed.confirmDeleteDoc', { name: d.name })
			)
		)
			return;
		removeDoc(step, d.id);
		docId = null;
	}

	/* ---------- marks ---------- */
	type Popover =
		| {
				kind: 'new';
				range: TextRange;
				text: string;
				rect: DOMRect;
				occurrences: TextRange[];
				fieldId?: string;
				transform?: Transform;
		  }
		| { kind: 'mark'; markId: string; rect: DOMRect };
	let popover = $state<Popover | null>(null);
	let activeField = $state<string | null>(null);
	const popMark = $derived.by(() => {
		const p = popover;
		return p?.kind === 'mark' ? step.marks.find((m) => m.id === p.markId) : undefined;
	});

	const ownIds = $derived(new Set(step?.fields.map((f) => f.id)));
	const labelOf = (id: string) => fieldLocation(wf.steps, id)?.field.label ?? '?';

	function withSelf(occ: TextRange[], r: TextRange) {
		const has = occ.some((o) => o.docId === r.docId && o.para === r.para && o.start === r.start);
		return has ? occ : [r, ...occ];
	}

	function onselect(s: SelectionInfo) {
		if (!doc) return;
		if (editMode) {
			if (doc.format !== 'txt')
				formatSel = { para: s.para, start: s.start, end: s.end, rect: s.rect };
			return;
		}
		const range = { docId: doc.id, para: s.para, start: s.start, end: s.end };
		if (overlapsMark(step.marks, range)) return say(t('ed.overlap'));
		const occurrences = withSelf(findOccurrences(step, previews, s.text), range);
		popover = { kind: 'new', range, text: s.text, rect: s.rect, occurrences };
	}

	function onrangeclick(id: string, rect: DOMRect) {
		if (id.startsWith('hint:')) {
			const [, si, oi] = id.split(':').map(Number);
			const sg = suggestions[si];
			const o = sg?.occurrences[oi];
			if (!o) return;
			const occurrences = withSelf(findOccurrences(step, previews, sg.text), o);
			popover = {
				kind: 'new',
				range: o,
				text: sg.text,
				rect,
				occurrences,
				fieldId: sg.fieldId,
				transform: sg.transform
			};
		} else {
			popover = { kind: 'mark', markId: id, rect };
			activeField = null;
		}
	}

	function closePopover() {
		popover = null;
		window.getSelection()?.removeAllRanges();
	}

	function createField(
		f: { label: string; example: string; multiline: boolean; transform?: Transform },
		all: boolean
	) {
		if (popover?.kind !== 'new') return;
		const kind = guessKind(f.example);
		const field: Field = {
			id: uid(),
			label: f.label,
			example: f.example,
			...(f.multiline ? { multiline: true } : {}),
			...(kind ? { kind } : {})
		};
		step.fields.push(field);
		addMarks(step, all ? popover.occurrences : [popover.range], field.id, f.transform);
		closePopover();
	}

	function linkField(fieldId: string, transform: Transform | undefined, all: boolean) {
		if (popover?.kind !== 'new') return;
		addMarks(step, all ? popover.occurrences : [popover.range], fieldId, transform);
		closePopover();
	}

	function updateMark(patch: Partial<Mark>) {
		if (!popMark) return;
		if ('transform' in patch && !patch.transform) delete popMark.transform;
		else Object.assign(popMark, patch);
	}

	function deleteMark() {
		if (!popMark) return;
		step.marks = step.marks.filter((m) => m.id !== popMark.id);
		popover = null;
	}

	function applySuggestion(s: Suggestion) {
		addMarks(step, s.occurrences, s.fieldId, s.transform);
	}

	function focusField(fieldId: string) {
		activeField = activeField === fieldId ? null : fieldId;
		const m =
			step.marks.find((x) => x.fieldId === fieldId && x.docId === doc?.id) ??
			step.marks.find((x) => x.fieldId === fieldId);
		if (activeField && m) {
			docId = m.docId;
			requestAnimationFrame(() =>
				document
					.querySelector(`[data-range="${m.id}"]`)
					?.scrollIntoView({ behavior: 'smooth', block: 'center' })
			);
		}
	}

	/** A field with no mark yet (e.g. «Стать»), opened for editing. */
	function addField() {
		const id = uid();
		step.fields.push({ id, label: t('ed.newFieldLabel'), example: '' });
		expandedField = id;
	}

	function deleteField(fieldId: string) {
		const usedLater = wf.steps
			.slice(stepIndex + 1)
			.some((s) => s.marks.some((m) => m.fieldId === fieldId));
		const msg = usedLater
			? t('ed.confirmDeleteFieldUsed', { name: labelOf(fieldId) })
			: t('ed.confirmDeleteField', { name: labelOf(fieldId) });
		if (!confirm(msg)) return;
		removeField(wf.steps, fieldId);
		if (activeField === fieldId) activeField = null;
	}

	/* ---------- derived view data ---------- */
	const ranges = $derived.by(() => {
		const out: Record<string, HighlightRange[]> = {};
		if (!doc) return out;
		const push = (para: string, r: HighlightRange) => {
			out[para] ??= [];
			out[para].push(r);
		};
		for (const m of step.marks) {
			if (m.docId !== doc.id) continue;
			const d = describeTransform(t, m.transform);
			push(m.para, {
				id: m.id,
				start: m.start,
				end: m.end,
				kind: ownIds.has(m.fieldId) ? 'own' : 'inherited',
				title: `${labelOf(m.fieldId)}${d ? ` (${d})` : ''}`
			});
		}
		for (const [si, s] of suggestions.entries())
			for (const [oi, o] of s.occurrences.entries())
				if (o.docId === doc.id)
					push(o.para, {
						id: `hint:${si}:${oi}`,
						start: o.start,
						end: o.end,
						kind: 'hint',
						title: t('ed.hintTitle', { name: labelOf(s.fieldId) })
					});
		return out;
	});

	const active = $derived.by(() => {
		const ids = new Set<string>();
		if (popMark) ids.add(popMark.id);
		if (activeField) for (const m of step.marks) if (m.fieldId === activeField) ids.add(m.id);
		return ids;
	});

	const markCount = (fieldId: string) => step.marks.filter((m) => m.fieldId === fieldId).length;
	const inherited = $derived(step ? inheritedFields(wf.steps, stepIndex) : []);
	/** Defaults may come from earlier steps' fields or this step's earlier fields. */
	const defaultOptions = (fieldId: string) =>
		availableFields(wf.steps, stepIndex).filter((o) => {
			if (o.stepIndex < stepIndex) return true;
			const own = step.fields.map((f) => f.id);
			return own.indexOf(o.field.id) < own.indexOf(fieldId);
		});

	/** Margin notes: one per mark (and suggestion) in the open document, by paragraph. */
	const notes = $derived.by(() => {
		const out: Record<string, MarginNote[]> = {};
		if (!doc) return out;
		const push = (para: string, n: MarginNote) => {
			out[para] ??= [];
			out[para].push(n);
		};
		const sorted = step.marks.filter((m) => m.docId === doc.id).sort((a, b) => a.start - b.start);
		for (const m of sorted) {
			const own = ownIds.has(m.fieldId);
			const f = fieldLocation(wf.steps, m.fieldId)?.field;
			const detail = [own && f?.defaultFrom ? t('ed.auto') : '', describeTransform(t, m.transform)]
				.filter(Boolean)
				.join(' · ');
			push(m.para, {
				id: m.id,
				kind: own ? 'own' : 'inherited',
				label: labelOf(m.fieldId),
				detail
			});
		}
		for (const [si, s] of suggestions.entries())
			for (const [oi, o] of s.occurrences.entries())
				if (o.docId === doc.id)
					push(o.para, { id: `hint:${si}:${oi}`, kind: 'hint', label: labelOf(s.fieldId) });
		return out;
	});

	const markText = (m: Mark) => previews[m.docId]?.text[m.para]?.slice(m.start, m.end) ?? '';

	let expandedField = $state<string | null>(null);
	const ownCount = (i: number) => wf.steps[i].fields.length;
	const inheritedCount = (i: number) => inheritedFields(wf.steps, i).length;

	/** File-name pattern split into text and `{Field}` tokens, for the pill view. */
	const nameParts = $derived(
		(doc?.outputName ?? '')
			.split(/(\{[^{}]+\})/)
			.filter(Boolean)
			.map((t) => {
				const m = t.match(/^\{(.+)\}$/);
				if (!m) return { text: t };
				const f = wf.steps.flatMap((s) => s.fields).find((x) => x.label === m[1].trim());
				return { text: m[1], kind: f ? (ownIds.has(f.id) ? 'own' : 'inh') : 'missing' };
			})
	);
	let editingName = $state(false);

	let runForm: HTMLFormElement;
	async function startRun() {
		await save.flush();
		runForm.submit();
	}

	/** Directory roles already used in this process, offered when linking another field. */
	const dirRoles = $derived([
		...new Set(
			wf.steps.flatMap((s) => s.fields.flatMap((f) => (f.directory ? [f.directory.role] : [])))
		)
	]);
</script>

<datalist id="dir-roles">
	{#each dirRoles as r (r)}<option value={r}></option>{/each}
</datalist>

<AppHeader crumbs={[{ href: '/', label: t('nav.processes') }]}>
	{#snippet title()}
		<input
			class="h-9 w-[min(28rem,60vw)] rounded-lg border border-transparent bg-transparent px-2 text-[17px] font-semibold hover:border-line focus:border-accent focus:bg-surface"
			bind:value={wf.name}
			aria-label={t('ed.workflowName')}
		/>
	{/snippet}
	{#snippet actions()}
		<SaveStatus state={save.state} />
		{#if data.runs.length}
			<details class="relative">
				<summary class="btn btn-sm list-none">{t('ed.runs', { n: data.runs.length })}</summary>
				<ul class="card absolute right-0 z-40 mt-1 max-h-80 w-72 overflow-auto p-1 shadow-lg">
					{#each data.runs as r (r.id)}
						<li>
							<a class="block truncate rounded-lg px-3 py-2 text-sm text-ink no-underline hover:bg-ground" href="/runs/{r.id}">{r.name}</a>
						</li>
					{/each}
				</ul>
			</details>
		{/if}
		<form bind:this={runForm} method="POST" action="/?/createRun">
			<input type="hidden" name="workflowId" value={workflowId} />
			<button type="button" class="btn btn-primary" onclick={startRun}>
				{t('ed.generate')} <Icon name="arrow" size={18} stroke={2.2} />
			</button>
		</form>
	{/snippet}
</AppHeader>

<section aria-label={t('ed.steps')} class="border-b border-line bg-surface">
	<ol class="flex items-stretch gap-2.5 overflow-x-auto px-6 py-3.5">
		{#each wf.steps as s, i (s.id)}
			<li class="flex items-center gap-2.5">
				<button
					class="flex min-w-56 cursor-pointer items-center gap-3 rounded-xl py-2.5 pr-4 pl-2.5 text-left {i === stepIndex
						? 'border-2 border-accent bg-[#f5f7ff]'
						: 'border border-line hover:bg-sunken'}"
					aria-current={i === stepIndex ? 'step' : undefined}
					onclick={() => selectStep(i)}
				>
					<span
						class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-bold {i === stepIndex
							? 'bg-accent text-white'
							: 'bg-ground'}">{i + 1}</span
					>
					<span class="flex min-w-0 flex-col leading-tight">
						<span class="max-w-48 truncate text-sm font-semibold">{s.name}</span>
						<span class="text-[13px] text-muted">
							{t('count.docs', { n: s.docs.length })} · {t('count.fields', { n: ownCount(i) })}{#if i > 0 && inheritedCount(i)}&nbsp;· {t('ed.fromEarlier', { n: inheritedCount(i) })}{/if}
						</span>
					</span>
				</button>
				{#if i < wf.steps.length - 1}<Icon name="chevron" size={18} class="text-faint" />{/if}
			</li>
		{/each}
		<li class="ml-1 flex items-center">
			<button class="btn h-[54px] rounded-xl border-[1.5px] border-dashed border-[#b8c0cc] bg-transparent text-muted" onclick={addStep}>
				<Icon name="plus" /> {t('ed.addStep')}
			</button>
		</li>
	</ol>
</section>

{#if step}
	<div class="flex flex-wrap items-start gap-6 px-6 pt-5 pb-12">
		<section aria-label={t('ed.stepDoc')} class="min-w-0 flex-[999_1_720px]">
			<div class="mb-4 flex flex-wrap items-center gap-2">
				<span class="text-[13px] font-semibold text-muted">{t('common.step', { n: stepIndex + 1 })}</span>
				<input class="input h-10 max-w-sm flex-1 font-semibold" bind:value={step.name} aria-label={t('ed.stepName')} />
				<button class="btn btn-sm btn-icon" aria-label={t('ed.moveEarlier')} disabled={stepIndex === 0} onclick={() => moveStep(stepIndex, -1)}>
					<Icon name="chevron-left" />
				</button>
				<button class="btn btn-sm btn-icon" aria-label={t('ed.moveLater')} disabled={stepIndex === wf.steps.length - 1} onclick={() => moveStep(stepIndex, 1)}>
					<Icon name="chevron" />
				</button>
				<button class="btn btn-sm btn-danger" disabled={wf.steps.length < 2} onclick={() => deleteStep(stepIndex)}>
					<Icon name="trash" /> {t('ed.deleteStep')}
				</button>
			</div>

			<div class="mb-3.5 flex flex-wrap items-center gap-3">
				<div class="segmented" role="tablist" aria-label={t('ed.stepDocs')}>
					{#each step.docs as d (d.id)}
						<button role="tab" aria-selected={d.id === doc?.id} class="max-w-56 truncate" title={d.name} onclick={() => {
								docId = d.id;
								editingKey = null;
							}}>
							{d.name}{#if d.format === 'txt'}<span class="ml-1.5 rounded bg-ground px-1 text-[11px] font-semibold text-muted">TXT</span>{/if}
						</button>
					{/each}
					<label class="flex h-9 cursor-pointer items-center gap-1 rounded-[7px] px-3 text-sm font-semibold text-muted hover:text-ink">
						<Icon name="plus" size={15} />
						{t(uploading ? 'ed.uploading' : 'ed.addDoc')}
						<input
							type="file"
							accept=".docx,.txt"
							multiple
							class="sr-only"
							onchange={(e) => {
								upload(e.currentTarget.files);
								e.currentTarget.value = '';
							}}
						/>
					</label>
				</div>
				{#if doc && previews[doc.id]}
					<button
						class="btn btn-sm {editMode ? 'border-accent bg-accent-soft text-accent-ink' : ''}"
						aria-pressed={editMode}
						onclick={() => {
							if (editMode && editingKey) cancelEdit();
							formatSel = null;
							editMode = !editMode;
							popover = null;
						}}
					>
						<Icon name="pencil" /> {t(editMode ? 'common.done' : 'ed.editText')}
					</button>
					{#if undoable.includes(doc.id)}
						<button class="btn btn-sm btn-ghost" onclick={() => undoEdit(doc.id)}>{t('ed.undoLast')}</button>
					{/if}
				{/if}
				<div class="flex-1"></div>
				<ul aria-label={t('ed.legend')} class="flex flex-wrap gap-3.5 text-[13px] text-muted">
					<li class="flex items-center gap-1.5"><span class="h-3 w-4 rounded-sm bg-own shadow-[inset_0_-2px_0_var(--color-own-line)]"></span>{t('ed.legendOwn')}</li>
					<li class="flex items-center gap-1.5"><span class="h-3 w-4 rounded-sm bg-inh shadow-[inset_0_-2px_0_var(--color-inh-line)]"></span>{t('ed.legendInh')}</li>
					<li class="flex items-center gap-1.5"><span class="w-4 border-t-2 border-dashed border-hint"></span>{t('ed.legendHint')}</li>
				</ul>
			</div>

			{#if fileProblems.length}
				<div class="mb-4 flex items-start gap-3 rounded-xl bg-own-soft px-4 py-3 text-sm text-own-ink" role="alert">
					<Icon name="alert" size={18} class="mt-0.5" />
					<div class="min-w-0 flex-1">
						<p class="mb-1 font-semibold">{t('conv.notAdded')}</p>
						<ul class="grid gap-1">
							{#each fileProblems as p, i (i)}<li>{p}</li>{/each}
						</ul>
					</div>
					<button class="font-semibold hover:underline" onclick={() => (fileProblems = [])}>{t('common.close')}</button>
				</div>
			{/if}
			{#if doc && previews[doc.id]}
				<div class="card mb-4 flex flex-wrap items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm">
					<span class="text-muted">{t('ed.fileName')}</span>
					{#if editingName}
						<input
							class="input h-9 flex-1"
							bind:value={doc.outputName}
							aria-label={t('ed.fileNamePattern')}
							placeholder={t('ed.fileNameExample')}
							onkeydown={(e) => e.key === 'Enter' && (editingName = false)}
						/>
						<button class="btn btn-sm" onclick={() => (editingName = false)}>{t('common.done')}</button>
					{:else}
						<span class="flex min-w-60 flex-1 flex-wrap items-center gap-1.5">
							{#each nameParts as part, i (i)}
								{#if part.kind}
									<span
										class="rounded-md px-2 py-0.5 text-[13px] font-semibold {part.kind === 'own'
											? 'bg-own-soft text-own-ink'
											: part.kind === 'inh'
												? 'bg-inh-soft text-inh-ink'
												: 'bg-danger-soft text-danger'}"
										title={part.kind === 'missing' ? t('ed.noSuchField') : undefined}>{part.text}</span
									>
								{:else}{part.text}{/if}
							{/each}
							<span class="text-muted">.{doc.format ?? 'docx'}</span>
						</span>
						<button class="btn btn-sm" onclick={() => (editingName = true)}>{t('ed.change')}</button>
					{/if}
					<a class="btn btn-sm btn-ghost no-underline" href="/api/documents/{doc.id}" download>
						<Icon name="download" /> {t('ed.sample')}
					</a>
					<label
						class="btn btn-sm btn-ghost cursor-pointer"
						title={t('ed.replaceHint')}
					>
						<Icon name="upload" />
						{t(replacing ? 'ed.replacing' : 'ed.replaceFile')}
						<input
							type="file"
							class="sr-only"
							accept={doc.format === 'txt' ? '.txt' : '.docx'}
							disabled={replacing}
							onchange={(e) => {
								replaceFile(e.currentTarget.files?.[0]);
								e.currentTarget.value = '';
							}}
						/>
					</label>
					<button class="btn btn-sm btn-ghost btn-icon" aria-label={t('ed.deleteDoc')} onclick={() => deleteDoc(doc)}>
						<Icon name="trash" />
					</button>
				</div>

				{#if editMode}
					<p class="mb-3 flex items-start gap-2 rounded-[10px] bg-accent-soft px-3 py-2 text-[13px] text-accent-ink">
						<Icon name="pencil" class="mt-0.5" />
						<span>
							{t('ed.keys.click')}
							<kbd>Enter</kbd> — {t('ed.keys.enter')}, <kbd>Ctrl/⌘+Enter</kbd> — {t('ed.keys.save')},
							<kbd>Esc</kbd> — {t('ed.keys.esc')}, <kbd>Backspace</kbd> / <kbd>Delete</kbd>
							{t('ed.keys.join')}{#if doc.format !== 'txt'}, <kbd>Shift+Enter</kbd> — {t('ed.keys.lineBreak')}.
								{t('ed.keys.format')}{:else}.{/if}
							{t('ed.keys.marks')}
						</span>
					</p>
				{:else}
					<p class="mb-3 text-[13px] text-muted">
						{t('ed.markHint')}
					</p>
				{/if}
				{#snippet paraEditor(p: PreviewParagraph)}
					{@const n = marksIn(p.key)}
					<div class="my-1 rounded-md bg-white ring-2 ring-accent">
						<textarea
							class="block w-full resize-none bg-transparent px-1.5 py-1 outline-none"
							style:font-size={p.runs[0]?.sz ? `${p.runs[0].sz}pt` : undefined}
							style:text-align={p.align === 'both' ? 'justify' : p.align}
							rows="1"
							aria-label={t('ed.paragraphText')}
							bind:value={editText}
							oninput={keepEdit}
							onkeydown={onEditKey}
							disabled={editBusy}
							use:autosize
						></textarea>
						<div class="flex flex-wrap items-center gap-2 border-t border-line-soft px-2 py-1.5 font-sans text-xs text-muted">
							{#if editError}
								<span class="flex items-center gap-1 text-danger"><Icon name="alert" size={14} /> {editError}</span>
							{:else if n}
								<span>{t('ed.marksInParagraph', { n })}</span>
							{/if}
							<span class="flex-1"></span>
							<button
								class="btn btn-sm btn-ghost h-8"
								disabled={editBusy}
								title={t('ed.newParagraphHint')}
								onclick={() => runDocAction({ action: 'split', para: p.key, text: editText, at: editText.length }, true)}
							>
								<Icon name="plus" size={14} /> {t('ed.paragraph')}
							</button>
							<button
								class="btn btn-sm btn-ghost h-8"
								disabled={editBusy}
								onclick={() => runDocAction({ action: 'delete', para: p.key })}
							>
								<Icon name="trash" size={14} /> {t('ed.paragraph')}
							</button>
							{#if tableKeys.has(p.key)}
								<button
									class="btn btn-sm btn-ghost h-8"
									disabled={editBusy}
									title={t('ed.rowHint')}
									onclick={() => runDocAction({ action: 'addRow', para: p.key, text: editText }, true)}
								>
									<Icon name="plus" size={14} /> {t('ed.row')}
								</button>
								<button
									class="btn btn-sm btn-ghost h-8"
									disabled={editBusy}
									onclick={() => runDocAction({ action: 'deleteRow', para: p.key })}
								>
									<Icon name="trash" size={14} /> {t('ed.row')}
								</button>
							{/if}
							<button class="btn btn-sm h-8" disabled={editBusy} onclick={cancelEdit}>{t('common.cancel')}</button>
							<button class="btn btn-sm btn-primary h-8" disabled={editBusy} onclick={() => saveEdit()}>
								{t(editBusy ? 'save.saving' : 'common.save')}
							</button>
						</div>
					</div>
				{/snippet}
				<DocPreview
					preview={previews[doc.id]}
					{ranges}
					{active}
					{notes}
					{editMode}
					{editingKey}
					{paraEditor}
					{onparaclick}
					{onselect}
					{onrangeclick}
					onerror={say}
				/>
				{#if editMode && formatSel && selFormat}
					{@const f = selFormat}
					<div
						role="toolbar"
						aria-label={t('ed.formatToolbar')}
						class="fixed z-50 flex items-center gap-1 rounded-xl border border-line bg-surface p-1 shadow-[0_8px_24px_rgb(22_27_38/0.16)]"
						style:left="{Math.max(12, Math.min(formatSel.rect.left, innerWidth - 330))}px"
						style:top="{Math.max(12, formatSel.rect.top - 52)}px"
					>
						<button class="btn btn-sm btn-icon font-bold {f.b ? 'bg-accent-soft text-accent-ink' : 'btn-ghost'}" aria-label={t('ed.bold')} aria-pressed={f.b} disabled={editBusy} onclick={() => applyFormat({ b: !f.b })}>{t('ed.boldLetter')}</button>
						<button class="btn btn-sm btn-icon font-paper italic {f.i ? 'bg-accent-soft text-accent-ink' : 'btn-ghost'}" aria-label={t('ed.italic')} aria-pressed={f.i} disabled={editBusy} onclick={() => applyFormat({ i: !f.i })}>{t('ed.italicLetter')}</button>
						<button class="btn btn-sm btn-icon underline {f.u ? 'bg-accent-soft text-accent-ink' : 'btn-ghost'}" aria-label={t('ed.underline')} aria-pressed={f.u} disabled={editBusy} onclick={() => applyFormat({ u: !f.u })}>{t('ed.underlineLetter')}</button>
						<label class="flex items-center gap-1 pl-1 text-[13px] text-muted">
							<span class="sr-only">{t('ed.fontSize')}</span>
							<select
								class="input h-9 w-20 px-2"
								value={f.sz ?? ''}
								disabled={editBusy}
								onchange={(e) => {
									const v = Number(e.currentTarget.value);
									if (v) applyFormat({ sz: v });
								}}
							>
								<option value="" disabled>—</option>
								{#each SIZES as size (size)}<option value={size}>{size}</option>{/each}
							</select>
							pt
						</label>
						<button class="btn btn-sm btn-ghost btn-icon" aria-label={t('ed.closeToolbar')} onclick={() => (formatSel = null)}>
							<Icon name="x" />
						</button>
					</div>
				{/if}
			{:else}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="flex min-h-96 flex-col items-center justify-center rounded-2xl border-2 border-dashed p-10 text-center {dragOver
						? 'border-accent bg-accent-soft'
						: 'border-[#b8c0cc]'}"
					ondragover={(e) => {
						e.preventDefault();
						dragOver = true;
					}}
					ondragleave={() => (dragOver = false)}
					ondrop={(e) => {
						e.preventDefault();
						dragOver = false;
						upload(e.dataTransfer?.files ?? null);
					}}
				>
					<span class="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-line bg-surface">
						<Icon name="upload" size={24} />
					</span>
					<p class="mb-2 text-lg font-semibold">{t('ed.uploadTitle')}</p>
					<p class="mb-5 max-w-md text-sm text-muted">
						{t('ed.uploadHint')}
					</p>
					<label class="btn btn-primary cursor-pointer">
						{t('ed.chooseFiles')}
						<input type="file" accept=".docx,.txt" multiple class="sr-only" onchange={(e) => upload(e.currentTarget.files)} />
					</label>
				</div>
			{/if}
		</section>

		<aside aria-label={t('ed.fields')} class="flex max-w-[400px] flex-[1_1_320px] flex-col gap-4">
			<section class="card p-[18px]">
				<div class="mb-1 flex items-center gap-2">
					<h2 class="section-title flex-1">{t('ed.stepFields')} <span class="font-medium text-muted">· {step.fields.length}</span></h2>
					<button class="btn btn-sm" title={t('ed.addFieldHint')} onclick={addField}>
						<Icon name="plus" size={14} /> {t('ed.addField')}
					</button>
				</div>
				<p class="mb-3 text-[13px] text-muted">
					{t(step.fields.length ? 'ed.fieldsHelp' : 'ed.fieldsEmpty')}
				</p>
				<ul class="flex flex-col gap-1">
					{#each step.fields as f (f.id)}
						{@const opts = defaultOptions(f.id)}
						{@const open = expandedField === f.id}
						<li class="rounded-[10px] {activeField === f.id || open ? 'bg-sunken' : ''}">
							<div class="flex items-center gap-1">
								<button
									class="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 rounded-[10px] p-2.5 text-left hover:bg-sunken"
									aria-expanded={open}
									onclick={() => (expandedField = open ? null : f.id)}
								>
									<span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] bg-own-soft text-own-ink">
										<Icon name="pencil" size={14} stroke={2.2} />
									</span>
									<span class="min-w-0">
										<span class="block truncate text-sm font-semibold">{f.label}</span>
										<span class="block truncate text-[13px] text-muted">
											{#if f.defaultFrom}{@const d = describeTransform(t, f.defaultFrom.transform)}{t('ed.autoFrom', { source: labelOf(f.defaultFrom.fieldId) + (d ? ` · ${d}` : '') })}{:else}{t('ed.sampleValue', { value: f.example })}{/if}
										</span>
									</span>
								</button>
								<button
									class="btn btn-ghost btn-sm shrink-0 px-2 {activeField === f.id ? 'text-accent' : ''}"
									title={t('ed.showInDoc')}
									aria-pressed={activeField === f.id}
									onclick={() => focusField(f.id)}
								>
									{t('count.places', { n: markCount(f.id) })}
								</button>
							</div>
							{#if open}
								<div class="grid gap-3 px-2.5 pt-1 pb-3">
									<label>
										<span class="label">{t('ed.fieldName')}</span>
										<input class="input h-10" bind:value={f.label} />
									</label>
									<label>
										<span class="label">{t('field.kind')}</span>
										<select
											class="input h-10"
											value={f.kind ?? 'text'}
											onchange={(e) => {
												const kind = e.currentTarget.value as NonNullable<Field['kind']>;
												if (kind === 'text') delete f.kind;
												else f.kind = kind;
												// previews in the editor use the example: show the feminine form
												if (kind === 'gender' && !parseGender(f.example)) f.example = 'f';
											}}
										>
											<option value="text">{t('field.kindText')}</option>
											<option value="date">{t('field.kindDate')}</option>
											<option value="number">{t('field.kindNumber')}</option>
											<option value="gender">{t('field.kindGender')}</option>
										</select>
									</label>
									{#if f.kind === 'gender'}
										<label>
											<span class="label">{t('ed.sample')}</span>
											<select class="input h-10" bind:value={f.example}>
												<option value="m">{t('field.genderM')}</option>
												<option value="f">{t('field.genderF')}</option>
												<option value="x">{t('field.genderX')}</option>
											</select>
										</label>
									{:else}
										<p class="text-[13px] text-muted">{t('ed.sampleFull', { value: f.example })}</p>
									{/if}
									<div class="grid gap-1.5 text-sm">
										<label class="flex items-center gap-2">
											<input type="checkbox" checked={!!f.required} onchange={(e) => (f.required = e.currentTarget.checked || undefined)} />
											{t('field.required')}
										</label>
										{#if !f.kind || f.kind === 'text'}
											<label class="flex items-center gap-2">
												<input type="checkbox" checked={!!f.multiline} onchange={(e) => (f.multiline = e.currentTarget.checked || undefined)} />
												{t('ed.multiline')}
											</label>
										{/if}
										{#if (!f.kind || f.kind === 'text' || f.kind === 'number') && /\d/.test(f.example)}
											<label class="flex items-center gap-2" title={t('field.autoNumberHint')}>
												<input type="checkbox" checked={!!f.autoNumber} onchange={(e) => (f.autoNumber = e.currentTarget.checked || undefined)} />
												{t('field.autoNumber')}
											</label>
										{/if}
									</div>
									<div class="grid gap-2 rounded-[10px] border border-line bg-surface p-3">
										<label>
											<span class="label flex items-center gap-1.5"><Icon name="book" size={14} /> {t('field.directory')}</span>
											<select
												class="input h-10"
												value={f.directory?.kind ?? ''}
												onchange={(e) => {
													const kind = e.currentTarget.value as EntryKind | '';
													f.directory = kind
														? {
																kind,
																role: f.directory?.role ?? (kind === 'person' ? t('field.dirRoleDefaultPerson') : t('field.dirRoleDefaultOrg')),
																attr: f.directory && isAttrOf(kind, f.directory.attr) ? f.directory.attr : 'name'
															}
														: null;
												}}
											>
												<option value="">{t('field.dirNone')}</option>
												<option value="person">{t('field.dirPerson')}</option>
												<option value="org">{t('field.dirOrg')}</option>
											</select>
										</label>
										{#if f.directory}
											{@const link = f.directory}
											<div class="grid grid-cols-2 gap-2">
												<label>
													<span class="label">{t('field.dirRole')}</span>
													<input
														class="input h-10"
														list="dir-roles"
														value={link.role}
														onchange={(e) => {
															const role = e.currentTarget.value.trim();
															if (role) f.directory = { ...link, role };
															else e.currentTarget.value = link.role;
														}}
													/>
												</label>
												<label>
													<span class="label">{t('field.dirAttr')}</span>
													<select class="input h-10" value={link.attr} onchange={(e) => (f.directory = { ...link, attr: e.currentTarget.value as EntryAttr })}>
														{#each ENTRY_ATTRS[link.kind] as a (a)}
															<option value={a}>{t(attrKey(link.kind, a))}</option>
														{/each}
													</select>
												</label>
											</div>
											<p class="text-[13px] text-muted">{t('field.dirRoleHint')}</p>
										{/if}
									</div>
									{#if opts.length}
										<div class="grid gap-2 rounded-[10px] border border-line bg-surface p-3">
											<label>
												<span class="label">{t('ed.autofill')}</span>
												<select
													class="input h-10"
													value={f.defaultFrom?.fieldId ?? ''}
													onchange={(e) => {
														const v = e.currentTarget.value;
														f.defaultFrom = v ? { fieldId: v, transform: f.defaultFrom?.transform } : null;
													}}
												>
													<option value="">{t('ed.noAutofill')}</option>
													{#each opts as o (o.field.id)}
														<option value={o.field.id}>{o.stepIndex === stepIndex ? '' : t('ed.stepPrefix', { n: o.stepIndex + 1 })}{o.field.label}</option>
													{/each}
												</select>
											</label>
											{#if f.defaultFrom}
												{@const src = fieldLocation(wf.steps, f.defaultFrom.fieldId)}
												<TransformEditor
													value={f.defaultFrom.transform}
													onchange={(t) => {
														if (f.defaultFrom) f.defaultFrom = { fieldId: f.defaultFrom.fieldId, ...(t ? { transform: t } : {}) };
													}}
												/>
												{#if src}
													<p class="text-[13px] text-muted">
														{t('ed.example')} <TransformPreview value={src.field.example} transform={f.defaultFrom.transform} />
													</p>
												{/if}
												<p class="text-[13px] text-muted">{t('ed.autofillHelp')}</p>
											{/if}
										</div>
									{/if}
									<button class="btn btn-sm btn-danger justify-self-start" onclick={() => deleteField(f.id)}>
										<Icon name="trash" /> {t('ed.deleteField')}
									</button>
								</div>
							{/if}
						</li>
					{/each}
				</ul>
			</section>

			{#if inherited.length}
				<section class="card p-[18px]">
					<h2 class="section-title mb-3">{t('ed.inherited')} <span class="font-medium text-muted">· {inherited.length}</span></h2>
					<ul class="flex flex-col text-sm">
						{#each inherited as o (o.field.id)}
							<li>
								<button
									class="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-1 py-2 text-left hover:bg-sunken {activeField === o.field.id ? 'bg-sunken' : ''}"
									aria-pressed={activeField === o.field.id}
									onclick={() => focusField(o.field.id)}
								>
									<Icon name="link" size={15} stroke={2.2} class="text-inh-line" />
									<span class="min-w-0 flex-1 truncate">{o.field.label}</span>
									<span class="text-[13px] text-muted">{t('ed.inheritedUse', { n: o.stepIndex + 1, count: o.count })}</span>
								</button>
							</li>
						{/each}
					</ul>
				</section>
			{/if}

			{#if suggestions.length}
				<section class="rounded-2xl border border-hint-border bg-hint-soft p-[18px]">
					<h2 class="section-title mb-1 text-[#2e1f7a]">{t('ed.suggestions')}</h2>
					<p class="mb-3 text-[13px] text-[#4a3f7a]">
						{t('ed.suggestionsHelp')}
					</p>
					<ul class="flex flex-col gap-2">
						{#each suggestions as s (s.fieldId + JSON.stringify(s.transform ?? {}))}
							{@const d = describeTransform(t, s.transform)}
							<li class="flex flex-col gap-2 rounded-xl border border-dashed border-[#a897f0] bg-surface p-3">
								<span class="font-paper text-[17px]">«{s.text}»</span>
								<span class="flex flex-wrap items-center gap-2 text-[13px] text-hint-ink">
									<span class="flex-1">→ {labelOf(s.fieldId)}{d ? ` · ${d}` : ''} · {t('count.places', { n: s.occurrences.length })}</span>
									<button class="btn btn-sm border-0 bg-hint-strong text-white hover:bg-hint-ink" onclick={() => applySuggestion(s)}>{t('ed.mark')}</button>
								</span>
							</li>
						{/each}
					</ul>
					{#if suggestions.length > 1}
						<button
							class="btn btn-sm mt-3 w-full border-hint-border text-hint-ink"
							onclick={() => {
								for (const s of suggestions) applySuggestion(s);
							}}
						>
							{t('ed.markAll')}
						</button>
					{/if}
				</section>
			{/if}
		</aside>
	</div>
{/if}

{#if popover && step}
	{#key popover.kind === 'mark' ? popover.markId : `${popover.range.para}:${popover.range.start}`}
		<MarkPopover
			mode={popover.kind === 'mark' && popMark
				? { kind: 'mark', mark: popMark, text: markText(popMark), rect: popover.rect }
				: popover.kind === 'new'
					? {
							kind: 'new',
							text: popover.text,
							rect: popover.rect,
							occurrences: popover.occurrences.length,
							fieldId: popover.fieldId,
							transform: popover.transform
						}
					: { kind: 'new', text: '', rect: popover.rect, occurrences: 0 }}
			steps={wf.steps}
			{stepIndex}
			oncreate={createField}
			onlink={linkField}
			onupdate={updateMark}
			ondelete={deleteMark}
			onclose={closePopover}
		/>
	{/key}
{/if}

{#if toast}
	<div class="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-4 rounded-xl bg-ink px-4 py-2.5 text-sm text-white shadow-lg" role="status">
		{toast}
		{#if toastAction}
			{@const a = toastAction}
			<button
				class="font-semibold text-[#9db4ff] hover:underline"
				onclick={() => {
					toast = '';
					a.run();
				}}>{a.label}</button
			>
		{/if}
	</div>
{/if}
