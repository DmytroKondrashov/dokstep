/**
 * Numbers in words, English (British style: “one hundred and five”) and Ukrainian (with the
 * right gender and plural forms: «одна тисяча», «дві гривні», «п’ять тисяч»), optionally as a
 * money amount: «forty-one pounds and fifty pence», «сорок одна гривня п’ятдесят копійок».
 * Pure rules, no library and no network.
 */

import type { Currency, WordsLang } from './types.ts';

export type { Currency, WordsLang };
export const CURRENCIES: Currency[] = ['UAH', 'USD', 'EUR', 'GBP'];

type Gender = 'm' | 'f' | 'n';
/** Ukrainian noun: forms for 1 / 2–4 / 5+ (and 11–14), and its gender. */
interface UkNoun {
	forms: [string, string, string];
	g: Gender;
}

const MONEY: Record<Currency, { en: [string, string, string, string]; uk: [UkNoun, UkNoun] }> = {
	UAH: {
		en: ['hryvnia', 'hryvnias', 'kopiyka', 'kopiykas'],
		uk: [
			{ forms: ['гривня', 'гривні', 'гривень'], g: 'f' },
			{ forms: ['копійка', 'копійки', 'копійок'], g: 'f' }
		]
	},
	USD: {
		en: ['dollar', 'dollars', 'cent', 'cents'],
		uk: [
			{ forms: ['долар', 'долари', 'доларів'], g: 'm' },
			{ forms: ['цент', 'центи', 'центів'], g: 'm' }
		]
	},
	EUR: {
		en: ['euro', 'euros', 'cent', 'cents'],
		uk: [
			{ forms: ['євро', 'євро', 'євро'], g: 'n' },
			{ forms: ['цент', 'центи', 'центів'], g: 'm' }
		]
	},
	GBP: {
		en: ['pound', 'pounds', 'penny', 'pence'],
		uk: [
			{ forms: ['фунт', 'фунти', 'фунтів'], g: 'm' },
			{ forms: ['пенс', 'пенси', 'пенсів'], g: 'm' }
		]
	}
};

/* ---------- reading a number ---------- */

export interface Amount {
	negative: boolean;
	/** Whole part. */
	int: number;
	/** Digits after the decimal separator, as written (`'5'`, `'50'`). */
	frac: string;
}

/**
 * Read `£41,500.50`, `41 500`, `18 000,50 грн`, `1.500` (thousands), `-3`. Currency signs,
 * letters and spaces are ignored. A separator followed by exactly three digits is a thousands
 * separator; the last separator followed by one or two digits is the decimal one.
 */
export function parseAmount(s: string): Amount | null {
	const t = s
		.replace(/[\s  ']/g, '')
		.replace(/[£$€₴]/g, '')
		.replace(/\p{L}+\.?/gu, '');
	const m = t.match(/^(-?)(\d[\d.,]*?)[.,]?$/);
	if (!m) return null;
	const body = m[2];
	let int = body;
	let frac = '';
	const last = Math.max(body.lastIndexOf(','), body.lastIndexOf('.'));
	// three digits after it make a thousands separator — unless the number starts with 0 («0,001»)
	if (last >= 0 && (body.length - last - 1 !== 3 || /^0[.,]/.test(body))) {
		int = body.slice(0, last);
		frac = body.slice(last + 1);
	}
	// thousands groups must be exactly three digits («1,2,3» is not a number)
	const groups = int.split(/[.,]/);
	if (groups.slice(1).some((g) => g.length !== 3) || !frac.match(/^\d*$/)) return null;
	const digits = groups.join('');
	if (!/^\d+$/.test(digits) || digits.length > 15) return null;
	return { negative: m[1] === '-', int: Number(digits), frac };
}

/* ---------- English ---------- */

const EN_ONES = [
	'zero',
	'one',
	'two',
	'three',
	'four',
	'five',
	'six',
	'seven',
	'eight',
	'nine',
	'ten',
	'eleven',
	'twelve',
	'thirteen',
	'fourteen',
	'fifteen',
	'sixteen',
	'seventeen',
	'eighteen',
	'nineteen'
];
const EN_TENS = [
	'',
	'',
	'twenty',
	'thirty',
	'forty',
	'fifty',
	'sixty',
	'seventy',
	'eighty',
	'ninety'
];
const EN_SCALES = ['', 'thousand', 'million', 'billion', 'trillion'];

const en99 = (n: number) =>
	n < 20 ? EN_ONES[n] : EN_TENS[Math.floor(n / 10)] + (n % 10 ? `-${EN_ONES[n % 10]}` : '');

function en999(n: number): string {
	const h = Math.floor(n / 100);
	const r = n % 100;
	if (!h) return en99(r);
	return `${EN_ONES[h]} hundred${r ? ` and ${en99(r)}` : ''}`;
}

export function enInteger(n: number): string {
	if (n === 0) return 'zero';
	const groups: number[] = [];
	for (let x = n; x > 0; x = Math.floor(x / 1000)) groups.push(x % 1000);
	const parts: string[] = [];
	for (let i = groups.length - 1; i >= 0; i--) {
		if (!groups[i]) continue;
		const words = en999(groups[i]) + (EN_SCALES[i] ? ` ${EN_SCALES[i]}` : '');
		// British style: “two thousand and five”
		parts.push(i === 0 && groups.length > 1 && groups[0] < 100 ? `and ${words}` : words);
	}
	return parts.join(' ');
}

/* ---------- Ukrainian ---------- */

const UK_ONES: Record<Gender, string[]> = {
	m: ['нуль', 'один', 'два', 'три', 'чотири', 'п’ять', 'шість', 'сім', 'вісім', 'дев’ять'],
	f: ['нуль', 'одна', 'дві', 'три', 'чотири', 'п’ять', 'шість', 'сім', 'вісім', 'дев’ять'],
	n: ['нуль', 'одне', 'два', 'три', 'чотири', 'п’ять', 'шість', 'сім', 'вісім', 'дев’ять']
};
const UK_TEENS = [
	'десять',
	'одинадцять',
	'дванадцять',
	'тринадцять',
	'чотирнадцять',
	'п’ятнадцять',
	'шістнадцять',
	'сімнадцять',
	'вісімнадцять',
	'дев’ятнадцять'
];
const UK_TENS = [
	'',
	'',
	'двадцять',
	'тридцять',
	'сорок',
	'п’ятдесят',
	'шістдесят',
	'сімдесят',
	'вісімдесят',
	'дев’яносто'
];
const UK_HUNDREDS = [
	'',
	'сто',
	'двісті',
	'триста',
	'чотириста',
	'п’ятсот',
	'шістсот',
	'сімсот',
	'вісімсот',
	'дев’ятсот'
];
const UK_SCALES: (UkNoun | null)[] = [
	null,
	{ forms: ['тисяча', 'тисячі', 'тисяч'], g: 'f' },
	{ forms: ['мільйон', 'мільйони', 'мільйонів'], g: 'm' },
	{ forms: ['мільярд', 'мільярди', 'мільярдів'], g: 'm' },
	{ forms: ['трильйон', 'трильйони', 'трильйонів'], g: 'm' }
];

/** Form of a noun after the number `n`: 1 → one, 2–4 → few, else many (11–14 → many). */
export function ukForm(n: number, forms: [string, string, string]): string {
	const r100 = n % 100;
	const r10 = n % 10;
	if (r100 >= 11 && r100 <= 14) return forms[2];
	if (r10 === 1) return forms[0];
	if (r10 >= 2 && r10 <= 4) return forms[1];
	return forms[2];
}

function uk999(n: number, g: Gender): string {
	const parts: string[] = [];
	const h = Math.floor(n / 100);
	const r = n % 100;
	if (h) parts.push(UK_HUNDREDS[h]);
	if (r >= 10 && r < 20) parts.push(UK_TEENS[r - 10]);
	else {
		if (r >= 20) parts.push(UK_TENS[Math.floor(r / 10)]);
		if (r % 10) parts.push(UK_ONES[g][r % 10]);
	}
	return parts.join(' ');
}

/** The whole number in words, the last group agreeing with a noun of gender `g`. */
export function ukInteger(n: number, g: Gender = 'm'): string {
	if (n === 0) return 'нуль';
	const groups: number[] = [];
	for (let x = n; x > 0; x = Math.floor(x / 1000)) groups.push(x % 1000);
	const parts: string[] = [];
	for (let i = groups.length - 1; i >= 0; i--) {
		const v = groups[i];
		if (!v) continue;
		const scale = UK_SCALES[i];
		parts.push(uk999(v, scale ? scale.g : g));
		if (scale) parts.push(ukForm(v, scale.forms));
	}
	return parts.join(' ');
}

/* ---------- fractions without a currency ---------- */

function enFraction(frac: string): string {
	return `point ${[...frac].map((d) => EN_ONES[Number(d)]).join(' ')}`;
}

const UK_PARTS: [string, string, string][] = [
	['десята', 'десятих', 'десятих'],
	['сота', 'сотих', 'сотих'],
	['тисячна', 'тисячних', 'тисячних']
];

/** «одна ціла п’ять десятих», «дві цілих двадцять п’ять сотих» (up to thousandths). */
function ukFraction(int: number, frac: string): string {
	const whole = `${ukInteger(int, 'f')} ${ukForm(int, ['ціла', 'цілих', 'цілих'])}`;
	const k = Number(frac);
	return `${whole} ${ukInteger(k, 'f')} ${ukForm(k, UK_PARTS[frac.length - 1])}`;
}

/* ---------- public ---------- */

/** A value in words, or null when it is not a number (the value is then left as is). */
export function numberToWords(value: string, lang: WordsLang, currency?: Currency): string | null {
	const a = parseAmount(value);
	if (!a) return null;
	const minus = a.negative ? (lang === 'en' ? 'minus ' : 'мінус ') : '';

	if (currency) {
		const minor = a.frac ? Number(a.frac.padEnd(2, '0').slice(0, 2)) : 0;
		if (lang === 'en') {
			const [one, many, minorOne, minorMany] = MONEY[currency].en;
			const major = `${enInteger(a.int)} ${a.int === 1 ? one : many}`;
			return (
				minus +
				(minor ? `${major} and ${enInteger(minor)} ${minor === 1 ? minorOne : minorMany}` : major)
			);
		}
		const [majorNoun, minorNoun] = MONEY[currency].uk;
		const major = `${ukInteger(a.int, majorNoun.g)} ${ukForm(a.int, majorNoun.forms)}`;
		return (
			minus +
			(minor
				? `${major} ${ukInteger(minor, minorNoun.g)} ${ukForm(minor, minorNoun.forms)}`
				: major)
		);
	}

	if (lang === 'en') return minus + enInteger(a.int) + (a.frac ? ` ${enFraction(a.frac)}` : '');
	if (!a.frac) return minus + ukInteger(a.int);
	return a.frac.length <= 3 ? minus + ukFraction(a.int, a.frac) : null;
}
