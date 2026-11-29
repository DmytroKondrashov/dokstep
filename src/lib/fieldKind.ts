import { parseDate } from './transform.ts';
import type { Field } from './types.ts';

/** Amount-looking text: digits with separators, an optional currency sign or code. */
const AMOUNT_RE = /^[£$€₴]?\s?\d[\d\s.,\u00a0]*\s?(?:грн\.?|UAH|USD|EUR|GBP)?$/i;

/** The field type a sample text suggests: a date, a number / amount, or plain text. */
export function guessKind(example: string): Field['kind'] {
	const v = example.trim();
	if (parseDate(v)) return 'date';
	if (AMOUNT_RE.test(v)) return 'number';
	return undefined;
}
