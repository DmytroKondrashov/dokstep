import { describe, expect, it } from 'vitest';
import { en } from '../src/lib/i18n/en.ts';
import { type Message, pickLang, translate } from '../src/lib/i18n/translate.ts';
import { uk } from '../src/lib/i18n/uk.ts';
import { applyDate, parseDate } from '../src/lib/transform.ts';

const texts = (m: Message) =>
	typeof m === 'string' ? [m] : (Object.values(m).filter(Boolean) as string[]);
const placeholders = (m: Message) =>
	new Set(texts(m).flatMap((s) => [...s.matchAll(/\{(\w+)\}/g)].map((x) => x[1])));

describe('translations', () => {
	it('both languages have exactly the same keys', () => {
		expect(Object.keys(en).sort()).toEqual(Object.keys(uk).sort());
	});

	it('every placeholder exists in both languages', () => {
		for (const key of Object.keys(uk) as (keyof typeof uk)[])
			expect([...placeholders(en[key])].sort(), key).toEqual([...placeholders(uk[key])].sort());
	});

	it('the English texts contain no Ukrainian letters (except quoted examples)', () => {
		// the help page quotes Ukrainian document examples on purpose
		const allowed = new Set([
			'pop.baseExample',
			'help.transforms1',
			'help.transforms3',
			'help.transforms4',
			'help.filling3'
		]);
		for (const [key, m] of Object.entries(en))
			if (!allowed.has(key)) expect(texts(m).join(' '), key).not.toMatch(/[А-Яа-яІіЇїЄєҐґ]/);
	});

	it('fills placeholders and picks plural forms', () => {
		expect(translate('uk', 'count.docs', { n: 1 })).toBe('1 документ');
		expect(translate('uk', 'count.docs', { n: 3 })).toBe('3 документи');
		expect(translate('uk', 'count.docs', { n: 5 })).toBe('5 документів');
		expect(translate('uk', 'count.docs', { n: 21 })).toBe('21 документ');
		expect(translate('en', 'count.docs', { n: 1 })).toBe('1 document');
		expect(translate('en', 'count.docs', { n: 3 })).toBe('3 documents');
		expect(translate('en', 'run.stepOf', { n: 2, total: 3 })).toBe('Step 2 of 3');
	});

	it('picks the saved language, else the browser’s', () => {
		expect(pickLang('en', 'uk-UA,uk;q=0.9')).toBe('en');
		expect(pickLang(undefined, 'uk-UA,uk;q=0.9,en;q=0.8')).toBe('uk');
		expect(pickLang(undefined, 'de-DE,en-US;q=0.8')).toBe('en');
		expect(pickLang(undefined, 'de-DE')).toBe('en');
		expect(pickLang('xx', null)).toBe('uk');
	});
});

describe('English and ISO dates', () => {
	it('reads them', () => {
		expect(parseDate('2026-08-05')?.toISOString().slice(0, 10)).toBe('2026-08-05');
		expect(parseDate('5 August 2026')?.toISOString().slice(0, 10)).toBe('2026-08-05');
		expect(parseDate('August 5, 2026')?.toISOString().slice(0, 10)).toBe('2026-08-05');
		expect(parseDate('5 Aug 2026')?.toISOString().slice(0, 10)).toBe('2026-08-05');
	});

	it('shifts them keeping their style, or writes the chosen one', () => {
		expect(applyDate('20 November 2026', { addDays: 3 })).toBe('23 November 2026');
		expect(applyDate('November 30, 2026', { addDays: 1 })).toBe('December 1, 2026');
		expect(applyDate('2026-12-31', { addDays: 1 })).toBe('2027-01-01');
		expect(applyDate('05.08.2026', { dateFormat: 'usEn' })).toBe('August 5, 2026');
		expect(applyDate('1 December 2026', { dateFormat: 'long' })).toBe('1 грудня 2026 року');
	});
});
