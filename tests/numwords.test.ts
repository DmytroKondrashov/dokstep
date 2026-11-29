import { describe, expect, it } from 'vitest';
import { enInteger, numberToWords, parseAmount, ukInteger } from '../src/lib/numwords.ts';

describe('reading amounts', () => {
	it.each([
		['41,500', 41500, ''],
		['£41,500.50', 41500, '50'],
		['18 000 грн', 18000, ''],
		['18 000,50 грн.', 18000, '50'],
		['1.500', 1500, ''],
		['1,5', 1, '5'],
		['UAH 1 234 567,89', 1234567, '89'],
		['$7', 7, ''],
		['3.14159', 3, '14159']
	])('%s', (s, int, frac) => expect(parseAmount(s)).toEqual({ negative: false, int, frac }));

	it('rejects text that is not a number', () => {
		expect(parseAmount('Junior Accountant')).toBeNull();
		expect(parseAmount('')).toBeNull();
		expect(parseAmount('1,2,3,,')).toBeNull();
	});
});

describe('English words', () => {
	it.each([
		[0, 'zero'],
		[7, 'seven'],
		[15, 'fifteen'],
		[42, 'forty-two'],
		[100, 'one hundred'],
		[105, 'one hundred and five'],
		[999, 'nine hundred and ninety-nine'],
		[1000, 'one thousand'],
		[2026, 'two thousand and twenty-six'],
		[32000, 'thirty-two thousand'],
		[41500, 'forty-one thousand five hundred'],
		[1000001, 'one million and one'],
		[2500000000, 'two billion five hundred million']
	])('%i', (n, words) => expect(enInteger(n)).toBe(words));

	it('money and decimals', () => {
		expect(numberToWords('£41,500.50', 'en', 'GBP')).toBe(
			'forty-one thousand five hundred pounds and fifty pence'
		);
		expect(numberToWords('£1', 'en', 'GBP')).toBe('one pound');
		expect(numberToWords('$1.01', 'en', 'USD')).toBe('one dollar and one cent');
		expect(numberToWords('2.5', 'en', 'EUR')).toBe('two euros and fifty cents');
		expect(numberToWords('3.25', 'en')).toBe('three point two five');
		expect(numberToWords('-12', 'en')).toBe('minus twelve');
		expect(numberToWords('n/a', 'en')).toBeNull();
	});
});

describe('Ukrainian words', () => {
	it.each([
		[0, 'нуль'],
		[1, 'один'],
		[11, 'одинадцять'],
		[21, 'двадцять один'],
		[200, 'двісті'],
		[1000, 'одна тисяча'],
		[2000, 'дві тисячі'],
		[5000, 'п’ять тисяч'],
		[11000, 'одинадцять тисяч'],
		[18000, 'вісімнадцять тисяч'],
		[21000, 'двадцять одна тисяча'],
		[22000, 'двадцять дві тисячі'],
		[41500, 'сорок одна тисяча п’ятсот'],
		[1000000, 'один мільйон'],
		[3002001, 'три мільйони дві тисячі один']
	])('%i', (n, words) => expect(ukInteger(n)).toBe(words));

	it('agrees with the currency’s gender and number', () => {
		expect(numberToWords('18 000 грн', 'uk', 'UAH')).toBe('вісімнадцять тисяч гривень');
		expect(numberToWords('1', 'uk', 'UAH')).toBe('одна гривня');
		expect(numberToWords('2', 'uk', 'UAH')).toBe('дві гривні');
		expect(numberToWords('22,50', 'uk', 'UAH')).toBe('двадцять дві гривні п’ятдесят копійок');
		expect(numberToWords('101,01', 'uk', 'UAH')).toBe('сто одна гривня одна копійка');
		expect(numberToWords('2', 'uk', 'USD')).toBe('два долари');
		expect(numberToWords('14', 'uk', 'USD')).toBe('чотирнадцять доларів');
		expect(numberToWords('1', 'uk', 'EUR')).toBe('одне євро');
		expect(numberToWords('5', 'uk', 'EUR')).toBe('п’ять євро');
	});

	it('fractions without a currency', () => {
		expect(numberToWords('1,5', 'uk')).toBe('одна ціла п’ять десятих');
		expect(numberToWords('2,25', 'uk')).toBe('дві цілих двадцять п’ять сотих');
		expect(numberToWords('0,001', 'uk')).toBe('нуль цілих одна тисячна');
	});
});
