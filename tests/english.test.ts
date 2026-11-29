import { describe, expect, it } from 'vitest';
import { suggestMarks } from '../src/lib/server/engine.ts';
import { applyTransform, genderOf } from '../src/lib/server/transform.ts';
import { formatName, parseGender, parseName, pickByGender } from '../src/lib/transform.ts';
import type { DocPreview, Step } from '../src/lib/types.ts';

describe('English names', () => {
	it('reads Latin-script names in English order, middle names included', () => {
		expect(parseName('Emily Carter')?.map((t) => t.role)).toEqual(['given', 'family']);
		expect(parseName('Emily Jane Carter')?.map((t) => t.role)).toEqual([
			'given',
			'middle',
			'family'
		]);
		expect(parseName('Emily CARTER')?.map((t) => t.role)).toEqual(['given', 'family']);
		expect(parseName('CARTER Emily')?.map((t) => t.role)).toEqual(['family', 'given']);
		// Ukrainian names keep the Ukrainian rules
		expect(parseName('Петренко Олена Іванівна')?.map((t) => t.role)).toEqual([
			'family',
			'given',
			'patronymic'
		]);
	});

	it('formats them, the surname as written', () => {
		const t = parseName('Emily Jane Carter')!;
		expect(formatName(t, 'givenFamily')).toBe('Emily Carter');
		expect(formatName(t, 'initialFamily')).toBe('E. J. Carter');
		expect(formatName(t, 'familyCommaGiven')).toBe('Carter, Emily Jane');
		expect(formatName(t, 'family')).toBe('Carter');
		expect(formatName(t, 'givenSurname')).toBe('Emily CARTER'); // Ukrainian official style still there
		const uk = parseName('Петренко Олена Іванівна')!;
		expect(formatName(uk, 'initialFamily')).toBe('О. І. Петренко');
		expect(formatName(uk, 'familyCommaGiven')).toBe('Петренко, Олена Іванівна');
	});

	it('possessive and its combinations', async () => {
		expect(await applyTransform('Emily Carter', { possessive: true })).toBe('Emily Carter’s');
		expect(
			await applyTransform('Emily Jane Carter', { nameFormat: 'givenFamily', possessive: true })
		).toBe('Emily Carter’s');
		expect(await applyTransform('James Patel', { possessive: true, letter: 'upper' })).toBe(
			'JAMES PATEL’S'
		);
	});
});

describe('choosing words by gender', () => {
	const he = { m: 'he', f: 'she', x: 'they' };

	it('reads gender values in both languages', () => {
		for (const v of ['m', 'Male', 'Mr.', 'чоловік', 'ч']) expect(parseGender(v), v).toBe('m');
		for (const v of ['f', 'female', 'Ms', 'Mrs', 'жінка', 'ж']) expect(parseGender(v), v).toBe('f');
		for (const v of ['x', 'they', 'Mx', 'non-binary']) expect(parseGender(v), v).toBe('x');
		expect(parseGender('Emily')).toBeNull();
	});

	it('falls back to the neutral text, else both forms', () => {
		expect(pickByGender(he, null)).toBe('they');
		expect(pickByGender({ m: 'ознайомлений', f: 'ознайомлена' }, null)).toBe(
			'ознайомлений/ознайомлена'
		);
	});

	it('detects the gender of Ukrainian names only; English names need a Gender field', async () => {
		expect(await genderOf('Петренко Олена Іванівна')).toBe('f');
		expect(await genderOf('Шевчук Максим Сергійович')).toBe('m');
		expect(await genderOf('Emily Carter')).toBeNull();
		expect(await applyTransform('f', { byGender: he, letter: 'capitalize' })).toBe('She');
		expect(await applyTransform('Emily Carter', { byGender: he })).toBe('they');
		expect(
			await applyTransform('Коваль Ірина Олегівна', { byGender: { m: 'він', f: 'вона' } })
		).toBe('вона');
	});
});

describe('suggestions find the new forms', () => {
	it('spots an amount written in words and an English possessive', async () => {
		const text = {
			'd#0': 'Salary: £32,000 (thirty-two thousand pounds).',
			'd#1': 'This is Emily Carter’s contract.'
		};
		const pv: DocPreview = { parts: [], text };
		const steps: Step[] = [
			{
				id: 's',
				name: 's',
				docs: [{ id: 'd', name: 'd', outputName: 'd' }],
				fields: [
					{ id: 'salary', label: 'Salary', example: '£32,000' },
					{ id: 'name', label: 'Name', example: 'Emily Carter' }
				],
				marks: []
			}
		];
		const found = await suggestMarks(steps, 's', { d: pv });
		const by = (text: string) => found.find((s) => s.text === text);
		expect(by('thirty-two thousand pounds')?.transform).toEqual({ words: 'en', currency: 'GBP' });
		expect(by('Emily Carter’s')?.transform).toMatchObject({ possessive: true });
	});
});
