import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import {
	keyOf,
	mergeTouched,
	partTexts,
	relocateMarks,
	remapMarks,
	splitTouched
} from '../src/lib/editor.ts';
import { documentOperation, documentPreview } from '../src/lib/server/documents.ts';
import type { DocPreview, Mark } from '../src/lib/types.ts';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const P = 'word/document.xml';
const k = (i: number) => keyOf(P, i);
const run = (t: string, rPr = '') => `<w:r>${rPr}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const para = (t: string, pPr = '') => `<w:p>${pPr}${run(t)}</w:p>`;
async function docx(body: string) {
	const zip = new JSZip();
	zip.file(P, `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`);
	return zip.generateAsync({ type: 'uint8array' });
}
const texts = async (d: Uint8Array) => partTexts(await documentPreview('docx', d), P);
const xmlOf = async (d: Uint8Array) => (await JSZip.loadAsync(d)).file(P)!.async('string');
const mark = (id: string, i: number, start: number, end: number): Mark => ({
	id,
	docId: 'd',
	para: k(i),
	start,
	end,
	fieldId: 'f'
});
/** Text under each mark, to check marks still point at the same words. */
const under = (pv: DocPreview, ms: Mark[]) =>
	Object.fromEntries(ms.map((m) => [m.id, pv.text[m.para].slice(m.start, m.end)]));

describe('paragraph operations (.docx)', () => {
	const body =
		para('Наказ про прийняття') +
		para('ПРИЙНЯТИ: Петренко Олену на посаду бухгалтера') +
		para('Директор Андрій МЕЛЬНИК');
	const marks = [mark('pib', 1, 10, 24), mark('pos', 1, 35, 45), mark('dir', 2, 9, 23)];

	it('split moves the marks after the cursor into the new paragraph and renumbers later ones', async () => {
		const r = await documentOperation('docx', await docx(body), {
			kind: 'split',
			para: k(1),
			at: 25
		});
		const pv = await documentPreview('docx', r.data);
		expect(partTexts(pv, P)).toEqual([
			'Наказ про прийняття',
			'ПРИЙНЯТИ: Петренко Олену ',
			'на посаду бухгалтера',
			'Директор Андрій МЕЛЬНИК'
		]);
		const m = remapMarks(marks, 'd', r.change!, splitTouched(P, 1, 25));
		expect(m.dropped).toBe(0);
		expect(under(pv, m.marks)).toEqual({
			pib: 'Петренко Олену',
			pos: 'бухгалтера',
			dir: 'Андрій МЕЛЬНИК'
		});
	});

	it('a split through a marked fragment drops only that mark', async () => {
		const r = await documentOperation('docx', await docx(body), {
			kind: 'split',
			para: k(1),
			at: 15
		});
		expect(remapMarks(marks, 'd', r.change!, splitTouched(P, 1, 15)).dropped).toBe(1);
	});

	it('merge joins with the next paragraph; marks of the second follow', async () => {
		const r = await documentOperation('docx', await docx(body), { kind: 'merge', para: k(1) });
		const pv = await documentPreview('docx', r.data);
		expect(partTexts(pv, P)).toHaveLength(2);
		const m = remapMarks(marks, 'd', r.change!, mergeTouched(P, 1, 45));
		expect(under(pv, m.marks)).toEqual({
			pib: 'Петренко Олену',
			pos: 'бухгалтера',
			dir: 'Андрій МЕЛЬНИК'
		});
	});

	it('delete drops the marks of the paragraph and renumbers the rest', async () => {
		const r = await documentOperation('docx', await docx(body), { kind: 'delete', para: k(0) });
		const pv = await documentPreview('docx', r.data);
		const m = remapMarks(marks, 'd', r.change!);
		expect(under(pv, m.marks)).toEqual({
			pib: 'Петренко Олену',
			pos: 'бухгалтера',
			dir: 'Андрій МЕЛЬНИК'
		});
		const del = await documentOperation('docx', await docx(body), { kind: 'delete', para: k(1) });
		expect(remapMarks(marks, 'd', del.change!).dropped).toBe(2);
	});

	it('keeps a section break on the last paragraph of its section when splitting', async () => {
		const sect = '<w:pPr><w:jc w:val="center"/><w:sectPr><w:pgSz w:w="11906"/></w:sectPr></w:pPr>';
		const r = await documentOperation(
			'docx',
			await docx(para('Перша частина. Друга частина.', sect)),
			{ kind: 'split', para: k(0), at: 15 }
		);
		const xml = await xmlOf(r.data);
		expect(xml.match(/<w:sectPr>/g)).toHaveLength(1);
		// the break sits in the second paragraph's properties (the one holding «Друга»)
		const second = xml.split('<w:p>')[2];
		expect(second).toContain('<w:sectPr>');
		expect(second).toContain('Друга');
		expect(xml.match(/<w:jc w:val="center"\/>/g)).toHaveLength(2); // the new paragraph keeps the style
	});

	it('formats a range: bold on, explicit off, size', async () => {
		let d = (
			await documentOperation('docx', await docx(body), {
				kind: 'format',
				para: k(1),
				start: 10,
				end: 24,
				set: { b: true, sz: 16 }
			})
		).data;
		let pv = await documentPreview('docx', d);
		const runs = (pv.parts[0].blocks[1] as { runs: { text: string; b?: boolean; sz?: number }[] })
			.runs;
		expect(runs.find((r) => r.text === 'Петренко Олену')).toMatchObject({ b: true, sz: 16 });
		expect(await texts(d)).toEqual(partTexts(await documentPreview('docx', await docx(body)), P));
		d = (
			await documentOperation('docx', d, {
				kind: 'format',
				para: k(1),
				start: 10,
				end: 24,
				set: { b: false }
			})
		).data;
		pv = await documentPreview('docx', d);
		expect(await xmlOf(d)).toContain('<w:b w:val="0"/>');
		const runs2 = (pv.parts[0].blocks[1] as { runs: { text: string; b?: boolean }[] }).runs;
		expect(runs2.find((r) => r.text === 'Петренко Олену')?.b).toBeUndefined();
	});
});

describe('table rows (.docx)', () => {
	const cell = (t: string) => `<w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr>${para(t)}</w:tc>`;
	const row = (a: string, b: string) => `<w:tr>${cell(a)}${cell(b)}</w:tr>`;
	const body =
		para('Перелік') + `<w:tbl>${row('1', 'Заява')}${row('2', 'Наказ')}</w:tbl>` + para('Кінець');
	const marks = [mark('end', 5, 0, 6)];

	it('adds an empty copy of the row below and renumbers what follows', async () => {
		const r = await documentOperation('docx', await docx(body), { kind: 'addRow', para: k(2) });
		const pv = await documentPreview('docx', r.data);
		expect(partTexts(pv, P)).toEqual(['Перелік', '1', 'Заява', '', '', '2', 'Наказ', 'Кінець']);
		expect(under(pv, remapMarks(marks, 'd', r.change!).marks)).toEqual({ end: 'Кінець' });
		expect(await xmlOf(r.data)).not.toMatch(/<w:tr>(?:(?!<\/w:tr>).)*<w:tr>/); // no nesting
		expect((await xmlOf(r.data)).match(/vMerge/g)).toHaveLength(4); // the copy is not merged
	});

	it('deletes a row, but never the last one', async () => {
		const r = await documentOperation('docx', await docx(body), { kind: 'deleteRow', para: k(4) });
		expect(await texts(r.data)).toEqual(['Перелік', '1', 'Заява', 'Кінець']);
		const one = await docx(`<w:tbl>${row('1', 'Заява')}</w:tbl>`);
		await expect(documentOperation('docx', one, { kind: 'deleteRow', para: k(0) })).rejects.toThrow(
			/останній рядок/
		);
	});

	it('does not merge paragraphs of different cells, and empties (not removes) a lone cell paragraph', async () => {
		await expect(
			documentOperation('docx', await docx(body), { kind: 'merge', para: k(1) })
		).rejects.toThrow(/клітинках/);
		const r = await documentOperation('docx', await docx(body), { kind: 'delete', para: k(2) });
		expect(await texts(r.data)).toEqual(['Перелік', '1', '', '2', 'Наказ', 'Кінець']);
	});
});

describe('line operations (.txt)', () => {
	const src = new TextEncoder().encode('Довідка\r\nВидана Петренко Олені\r\nДиректор');
	const dec = (d: Uint8Array) => new TextDecoder().decode(d);
	it('splits, merges and deletes lines, keeping the line endings', async () => {
		expect(
			dec((await documentOperation('txt', src, { kind: 'split', para: 'text#1', at: 7 })).data)
		).toBe('Довідка\r\nВидана \r\nПетренко Олені\r\nДиректор');
		expect(dec((await documentOperation('txt', src, { kind: 'merge', para: 'text#0' })).data)).toBe(
			'ДовідкаВидана Петренко Олені\r\nДиректор'
		);
		expect(
			dec((await documentOperation('txt', src, { kind: 'delete', para: 'text#2' })).data)
		).toBe('Довідка\r\nВидана Петренко Олені');
		await expect(documentOperation('txt', src, { kind: 'addRow', para: 'text#0' })).rejects.toThrow(
			/\.txt/
		);
	});
});

describe('replacing the file keeps the marks', () => {
	it('follows marks through inserted paragraphs, edited words and moved text; counts the lost ones', async () => {
		const oldPv = await documentPreview(
			'docx',
			await docx(
				para('НАКАЗ') +
					para('Прийняти Петренко Олену на посаду бухгалтера') +
					para('Підпис: Андрій МЕЛЬНИК') +
					para('Термін 3 місяці')
			)
		);
		const newPv = await documentPreview(
			'docx',
			await docx(
				para('ТОВ «Світанок»') +
					para('НАКАЗ № 45') +
					para('Прийняти громадянку Петренко Олену на посаду бухгалтера') +
					para('Затверджую.') +
					para('Підпис: Андрій МЕЛЬНИК')
			)
		);
		const marks = [
			mark('pib', 1, 9, 23),
			mark('pos', 1, 34, 44),
			mark('dir', 2, 8, 22),
			mark('term', 3, 7, 15)
		];
		const r = relocateMarks(marks, oldPv, newPv, 'd');
		expect(r.lost).toBe(1); // «3 місяці» is gone from the new version
		expect(under(newPv, r.marks)).toEqual({
			pib: 'Петренко Олену',
			pos: 'бухгалтера',
			dir: 'Андрій МЕЛЬНИК'
		});
		expect(r.marks.find((m) => m.id === 'dir')?.para).toBe(k(4));
	});
});
