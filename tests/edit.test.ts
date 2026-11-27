import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { applyEdits, shiftMarks, textEdits } from '../src/lib/editor.ts';
import {
	addDocument,
	createWorkflow,
	getDocument,
	getWorkflow,
	saveDocumentEdit,
	saveWorkflow,
	undoDocumentEdit
} from '../src/lib/server/db.ts';
import { editDocxParagraph } from '../src/lib/server/docx/edit.ts';
import { documentPreview, editDocumentText } from '../src/lib/server/documents.ts';
import type { Mark } from '../src/lib/types.ts';

const mark = (id: string, start: number, end: number): Mark => ({
	id,
	docId: 'd',
	para: 'p#0',
	start,
	end,
	fieldId: 'f'
});

describe('textEdits + shiftMarks', () => {
	it('finds each changed spot separately, on word boundaries', () => {
		expect(textEdits('abc', 'abc')).toEqual([]);
		expect(textEdits('Прийняти Петренко на посаду', 'Прийняти пані Петренко на посаду')).toEqual([
			{ start: 9, end: 9, text: 'пані ' }
		]);
		expect(textEdits('з 01.12.2026.', 'з 1 грудня 2026.')).toEqual([
			{ start: 2, end: 8, text: '1 грудня ' }
		]);
		const before = 'ПЕТРЕНКО Олену на посаду бухгалтера з окладом 18 000 грн на місяць';
		const after =
			'Громадянку ПЕТРЕНКО Олену на посаду бухгалтера з окладом 18 000 гривень на місяць';
		const edits = textEdits(before, after);
		expect(edits).toEqual([
			{ start: 0, end: 0, text: 'Громадянку ' },
			{ start: 53, end: 56, text: 'гривень' }
		]);
		expect(applyEdits(before, edits)).toBe(after);
	});

	it('keeps marks between two separate edits', () => {
		const before = 'ПЕТРЕНКО Олену на посаду бухгалтера з окладом 18 000 грн на місяць';
		const after =
			'Громадянку ПЕТРЕНКО Олену на посаду бухгалтера з окладом 18 000 гривень на місяць';
		const marks = [mark('pib', 0, 14), mark('pos', 25, 35), mark('sum', 46, 52)];
		const r = shiftMarks(marks, 'd', 'p#0', textEdits(before, after));
		expect(r.dropped).toBe(0);
		for (const [id, text] of [
			['pib', 'ПЕТРЕНКО Олену'],
			['pos', 'бухгалтера'],
			['sum', '18 000']
		]) {
			const m = r.marks.find((x) => x.id === id)!;
			expect(after.slice(m.start, m.end)).toBe(text);
		}
	});

	it('moves marks after an edit, resizes a mark an edit is inside, drops partly overwritten ones', () => {
		// "AAAA BBBB CCCC": marks on AAAA [0,4), BBBB [5,9), CCCC [10,14)
		const marks = [
			mark('a', 0, 4),
			mark('b', 5, 9),
			mark('c', 10, 14),
			{ ...mark('o', 0, 4), para: 'p#1' }
		];
		const t = 'AAAA BBBB CCCC';
		const ins = shiftMarks(marks, 'd', 'p#0', textEdits(t, 'AAAA XX BBBB CCCC'));
		expect(ins.marks.map((m) => [m.id, m.start, m.end])).toEqual([
			['a', 0, 4],
			['b', 8, 12],
			['c', 13, 17],
			['o', 0, 4]
		]);
		const inside = shiftMarks(marks, 'd', 'p#0', textEdits(t, 'AAAA BBxBB CCCC'));
		expect(inside.marks.find((m) => m.id === 'b')).toMatchObject({ start: 5, end: 10 });
		expect(shiftMarks(marks, 'd', 'p#0', textEdits(t, 'AAAA BBXXXCC')).dropped).toBe(2);
		expect(shiftMarks(marks, 'd', 'p#0', textEdits(t, 'AAAA  CCCC')).dropped).toBe(1);
	});
});

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
async function docx(body: string) {
	const zip = new JSZip();
	zip.file(
		'word/document.xml',
		`<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`
	);
	return zip.generateAsync({ type: 'uint8array' });
}
const xmlOf = async (d: Uint8Array) =>
	(await JSZip.loadAsync(d)).file('word/document.xml')!.async('string');

describe('editing .docx text', () => {
	const body =
		'<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Наказ</w:t></w:r><w:r><w:t xml:space="preserve"> від </w:t></w:r>' +
		'<w:r><w:rPr><w:highlight w:val="yellow"/></w:rPr><w:t>05.08.2026</w:t></w:r></w:p><w:p/>';

	it('rewrites only the changed part and keeps the formatting around it', async () => {
		const out = await editDocxParagraph(
			await docx(body),
			'word/document.xml#0',
			'Наказ № 7 від 05.08.2026'
		);
		expect((await documentPreview('docx', out)).text['word/document.xml#0']).toBe(
			'Наказ № 7 від 05.08.2026'
		);
		const xml = await xmlOf(out);
		expect(xml).toContain('<w:b/></w:rPr><w:t>Наказ</w:t>'); // untouched bold run
		// the insertion lands after the plain space, so it is plain too
		expect(xml).toContain('<w:r><w:t xml:space="preserve">№ 7 </w:t></w:r>');
		expect(xml).toContain('<w:highlight w:val="yellow"/></w:rPr><w:t>05.08.2026</w:t>'); // example highlight kept
	});

	it('replaces, deletes, writes line breaks, and fills an empty paragraph', async () => {
		let d = await editDocxParagraph(
			await docx(body),
			'word/document.xml#0',
			'Розпорядження від 05.08.2026'
		);
		d = await editDocxParagraph(d, 'word/document.xml#1', 'Директор\nАндрій МЕЛЬНИК');
		const pv = await documentPreview('docx', d);
		expect(pv.text).toEqual({
			'word/document.xml#0': 'Розпорядження від 05.08.2026',
			'word/document.xml#1': 'Директор\nАндрій МЕЛЬНИК'
		});
		d = await editDocxParagraph(d, 'word/document.xml#0', 'Розпорядження');
		expect((await documentPreview('docx', d)).text['word/document.xml#0']).toBe('Розпорядження');
	});
});

describe('editing .txt text', () => {
	it('changes one line, keeps the others and the line endings', async () => {
		const src = new TextEncoder().encode('Довідка\r\nВидана Петренко\r\n');
		const out = await editDocumentText('txt', src, 'text#1', 'Видана пані Петренко');
		expect(new TextDecoder().decode(out)).toBe('Довідка\r\nВидана пані Петренко\r\n');
		await expect(editDocumentText('txt', src, 'text#1', 'два\nрядки')).rejects.toThrow();
	});
});

describe('stored edits', () => {
	it('saves the document and its moved marks together, and undo restores both', async () => {
		const wf = createWorkflow('Редагування');
		const data = new TextEncoder().encode('Видана Петренко Олені');
		const pv = await documentPreview('txt', data);
		const id = addDocument(wf.id, 'a.txt', data, pv);
		const m: Mark = { id: 'm', docId: id, para: 'text#0', start: 7, end: 21, fieldId: 'f' };
		saveWorkflow(
			wf.id,
			{
				name: wf.name,
				description: '',
				steps: [
					{
						id: 's',
						name: 's',
						docs: [{ id, name: 'a', format: 'txt', outputName: 'a' }],
						fields: [],
						marks: [m]
					}
				]
			},
			1
		);

		const next = await editDocumentText('txt', data, 'text#0', 'Довідку видана Петренко Олені');
		const moved = shiftMarks(
			[m],
			id,
			'text#0',
			textEdits('Видана Петренко Олені', 'Довідку видана Петренко Олені')
		).marks;
		saveDocumentEdit(getWorkflow(wf.id)!, id, next, await documentPreview('txt', next), moved);
		expect(getDocument(id)!.preview.text['text#0']).toBe('Довідку видана Петренко Олені');
		expect(getWorkflow(wf.id)!.steps[0].marks[0]).toMatchObject({ start: 15, end: 29 });
		expect(getDocument(id)!.canUndo).toBe(true);

		const back = undoDocumentEdit(getWorkflow(wf.id)!, id)!;
		expect(back.preview.text['text#0']).toBe('Видана Петренко Олені');
		expect(getWorkflow(wf.id)!.steps[0].marks[0]).toMatchObject({ start: 7, end: 21 });
		expect(getDocument(id)!.canUndo).toBe(false);
	});
});
