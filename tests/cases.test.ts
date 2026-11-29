import { describe, expect, it } from 'vitest';
import { guessKind } from '../src/lib/fieldKind.ts';
import { conversionHint } from '../src/lib/fileFormats.ts';
import { nextNumber } from '../src/lib/numbering.ts';
import { createRun, getWorkflow } from '../src/lib/server/db.ts';
import { createDemoWorkflow } from '../src/lib/server/demo.ts';
import { startValues } from '../src/lib/server/engine.ts';

describe('automatic numbering', () => {
	it.each([
		['45-к', '46-к'],
		['EC-045', 'EC-046'],
		['№ 229-АД', '№ 230-АД'],
		['99', '100'],
		['009', '010'],
		['2026/17', '2026/18']
	])('%s → %s', (a, b) => expect(nextNumber(a)).toBe(b));

	it('has nothing to count without digits', () => expect(nextNumber('без номера')).toBeNull());

	it('a new case continues after the newest case, or after the sample', async () => {
		const wf = getWorkflow(await createDemoWorkflow('uk'))!;
		const order = wf.steps[1].fields.find((f) => f.label === 'Номер наказу')!;
		expect(startValues(wf)[order.id]).toBe('46-к'); // after the sample's 45-к

		createRun(wf.id, 'first', { [order.id]: '101-к' });
		expect(startValues(wf)[order.id]).toBe('102-к');
	});

	it('duplicating copies the values but moves numbers on', async () => {
		const wf = getWorkflow(await createDemoWorkflow('en'))!;
		const contract = wf.steps[1].fields.find((f) => f.label === 'Contract number')!;
		const name = wf.steps[0].fields.find((f) => f.label === 'Candidate name')!;
		const source = createRun(wf.id, 'source', {
			[name.id]: 'James Patel',
			[contract.id]: 'EC-200'
		});
		const copy = startValues(wf, source.values);
		expect(copy[name.id]).toBe('James Patel');
		expect(copy[contract.id]).toBe('EC-201');
	});
});

describe('field type from the sample text', () => {
	it.each([
		['05.08.2026', 'date'],
		['5 August 2026', 'date'],
		['2026-08-05', 'date'],
		['18 000', 'number'],
		['£32,000', 'number'],
		['18 000 грн', 'number'],
		['45-к', undefined],
		['3 місяці', undefined],
		['Петренко Олена', undefined]
	])('%s → %s', (example, kind) => expect(guessKind(example)).toBe(kind));
});

describe('unsupported files get a conversion hint', () => {
	it.each([
		['Наказ.docx', null],
		['note.TXT', null],
		['old.doc', 'conv.doc'],
		['libre.odt', 'conv.odt'],
		['scan.pdf', 'conv.pdf'],
		['mac.pages', 'conv.pages'],
		['letter.rtf', 'conv.rtf'],
		['photo.jpg', 'conv.other']
	])('%s', (name, hint) => expect(conversionHint(name)).toBe(hint));
});
