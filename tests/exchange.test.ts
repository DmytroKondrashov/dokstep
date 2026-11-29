import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import {
	createRun,
	getDocument,
	getDocumentData,
	getPreviews,
	getWorkflow,
	listRuns,
	listWorkflows,
	saveRun
} from '../src/lib/server/db.ts';
import { createDemoWorkflow } from '../src/lib/server/demo.ts';
import { exportWorkflows, importPackage } from '../src/lib/server/exchange.ts';
import type { Workflow } from '../src/lib/types.ts';

/** Every mark of a process with the text it covers, in a comparable shape. */
function markedTexts(wf: Workflow) {
	const pv = getPreviews(wf.id);
	return wf.steps
		.flatMap((s, si) =>
			s.marks.map(
				(m) =>
					`${si}|${m.fieldId}|${JSON.stringify(m.transform ?? {})}|${pv[m.docId].text[m.para].slice(m.start, m.end)}`
			)
		)
		.sort();
}

async function manifestOf(data: Uint8Array) {
	return JSON.parse(await (await JSZip.loadAsync(data)).file('manifest.json')!.async('string'));
}

describe('export / import of processes', () => {
	it('round-trips a process: same steps, fields, marks and byte-identical samples, as a new copy', async () => {
		const id = await createDemoWorkflow();
		const wf = getWorkflow(id)!;
		const run = createRun(id, 'Справа Шевчука');
		saveRun(run.id, run.name, { [wf.steps[0].fields[2].id]: 'Шевчук Максим Сергійович' }, 1);

		const pkg = await exportWorkflows([id], true);
		const res = await importPackage(pkg);
		expect(res.workflows).toHaveLength(1);
		expect(res.droppedMarks).toBe(0);
		const copy = getWorkflow(res.workflows[0].id)!;

		expect(copy.id).not.toBe(id);
		expect(copy.name).toMatch(/^Прийняття на роботу \(приклад\)( \(\d+\))?$/);
		expect(copy.name).not.toBe(wf.name); // the original exists, so the copy gets a suffix
		expect(copy.steps.map((s) => [s.name, s.fields.map((f) => f.label)])).toEqual(
			wf.steps.map((s) => [s.name, s.fields.map((f) => f.label)])
		);
		expect(markedTexts(copy)).toEqual(markedTexts(wf));
		const pairs = wf.steps.flatMap((s, si) =>
			s.docs.map((d, di) => [d.id, copy.steps[si].docs[di].id])
		);
		for (const [a, b] of pairs) {
			expect(b).not.toBe(a);
			expect(getDocumentData(b)!.data).toEqual(getDocumentData(a)!.data);
			expect(getDocument(b)!.workflowId).toBe(copy.id);
		}
		const runs = listRuns(copy.id);
		expect(runs.map((r) => r.name)).toEqual(['Справа Шевчука']);
		expect(Object.values(runs[0].values)).toEqual(['Шевчук Максим Сергійович']);
	});

	it('leaves cases (personal data) out unless asked', async () => {
		const id = await createDemoWorkflow();
		createRun(id, 'Справа');
		const m = await manifestOf(await exportWorkflows([id], false));
		expect(m.workflows[0].runs).toBeUndefined();
		expect(JSON.stringify(m)).not.toContain('Справа');
	});

	it('drops marks and defaults that point nowhere in a tampered package', async () => {
		const id = await createDemoWorkflow();
		const zip = await JSZip.loadAsync(await exportWorkflows([id], false));
		const m = await manifestOf(await zip.generateAsync({ type: 'uint8array' }));
		const step = m.workflows[0].steps[1];
		step.marks[0].end = 99999; // beyond the paragraph
		step.marks[1].fieldId = 'nope'; // unknown field
		step.marks.push({ ...step.marks[2], id: 'dup' }); // overlaps another mark
		step.fields[0].defaultFrom = { fieldId: 'nope' };
		step.fields[0].label = '<script>alert(1)</script>'.repeat(100); // only shortened, never run
		zip.file('manifest.json', JSON.stringify(m));
		const res = await importPackage(await zip.generateAsync({ type: 'uint8array' }));
		expect(res.droppedMarks).toBe(3);
		const copy = getWorkflow(res.workflows[0].id)!;
		expect(copy.steps[1].fields[0].defaultFrom).toBeNull();
		expect(copy.steps[1].fields[0].label.length).toBe(300);
	});

	it('rejects damaged or foreign files and imports nothing from them', async () => {
		await expect(importPackage(new TextEncoder().encode('hello'))).rejects.toThrow(
			/не файл експорту/
		);
		const foreign = new JSZip();
		foreign.file('manifest.json', JSON.stringify({ format: 'other', version: 1, workflows: [] }));
		await expect(
			importPackage(await foreign.generateAsync({ type: 'uint8array' }))
		).rejects.toThrow(/не файл експорту/);

		const id = await createDemoWorkflow();
		const ok = await JSZip.loadAsync(await exportWorkflows([id], false));
		const newer = await manifestOf(await ok.generateAsync({ type: 'uint8array' }));
		newer.version = 99;
		ok.file('manifest.json', JSON.stringify(newer));
		await expect(importPackage(await ok.generateAsync({ type: 'uint8array' }))).rejects.toThrow(
			/новішою версією/
		);

		// two processes, the second one broken: neither is imported
		const two = await JSZip.loadAsync(await exportWorkflows([id, id], false));
		const m = await manifestOf(await two.generateAsync({ type: 'uint8array' }));
		m.workflows[1].documents[0].file = 'documents/missing.docx';
		// unique names: other test files add processes to the same database in parallel
		const tag = `all-or-nothing ${Date.now()}`;
		m.workflows[0].name = `${tag} A`;
		m.workflows[1].name = `${tag} B`;
		two.file('manifest.json', JSON.stringify(m));
		await expect(importPackage(await two.generateAsync({ type: 'uint8array' }))).rejects.toThrow(
			/бракує файлу/
		);
		// the valid first process was not imported either
		expect(listWorkflows().filter((w) => w.name.startsWith(tag))).toEqual([]);
	});
});
