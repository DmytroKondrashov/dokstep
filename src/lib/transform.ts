import type { Key, T } from './i18n/translate.ts';
import type {
	Case,
	DateFormat,
	DeclineAs,
	Gender,
	LetterCase,
	NameFormat,
	Transform
} from './types.ts';

/* Client-safe transform helpers. Declension needs shevchenko and runs on the server
   (#lib/server/transform.ts); everything else is plain string work. */

/* Labels are i18n keys (see #lib/i18n); the options themselves are language-neutral. */

export const CASES: { id: Case; label: Key }[] = (
	['nom', 'gen', 'dat', 'acc', 'ins', 'loc', 'voc'] as const
).map((id) => ({ id, label: `tf.case.${id}` as const }));

export const DECLINE_AS: { id: DeclineAs; label: Key }[] = (
	['name', 'rank', 'appointment'] as const
).map((id) => ({ id, label: `tf.declineAs.${id}` as const }));

/** Ukrainian official style (surname in capitals). */
export const NAME_FORMATS_UK: { id: NameFormat; label: Key }[] = (
	['surnameFull', 'givenSurname', 'initialsSurname', 'surnameInitials', 'surname'] as const
).map((id) => ({ id, label: `tf.name.${id}` as const }));

/** Common / English style (the surname as written). */
export const NAME_FORMATS_PLAIN: { id: NameFormat; label: Key }[] = (
	['givenFamily', 'initialFamily', 'familyCommaGiven', 'family'] as const
).map((id) => ({ id, label: `tf.name.${id}` as const }));

export const NAME_FORMATS: { id: NameFormat; label: Key }[] = [
	{ id: 'full', label: 'tf.name.full' },
	...NAME_FORMATS_UK,
	...NAME_FORMATS_PLAIN
];

export const LETTER_CASES: { id: LetterCase; label: Key }[] = (
	['upper', 'lower', 'capitalize'] as const
).map((id) => ({ id, label: `tf.letter.${id}` as const }));

/** Date formats are shown by example, which reads the same in any interface language. */
export const DATE_FORMATS: { id: DateFormat; example: string }[] = [
	{ id: 'short', example: '05.08.2026' },
	{ id: 'long', example: '5 серпня 2026 року' },
	{ id: 'quoted', example: '«05» серпня 2026 року' },
	{ id: 'iso', example: '2026-08-05' },
	{ id: 'longEn', example: '5 August 2026' },
	{ id: 'usEn', example: 'August 5, 2026' }
];

/** True for a transform that changes nothing. */
export function isIdentity(t: Transform | undefined | null): boolean {
	if (!t) return true;
	return (
		!hasGenderChoice(t) &&
		!t.addDays &&
		!t.dateFormat &&
		!t.words &&
		(!t.case || t.case === 'nom') &&
		(!t.nameFormat || t.nameFormat === 'full') &&
		!t.possessive &&
		!t.letter
	);
}

const hasGenderChoice = (t: Transform) =>
	!!t.byGender && Object.values(t.byGender).some((v) => v?.trim());

/** Drop no-op keys so stored transforms stay small and comparable. */
export function cleanTransform(t: Transform | undefined | null): Transform | undefined {
	if (!t) return undefined;
	const out: Transform = {};
	if (hasGenderChoice(t)) {
		const g: Partial<Record<Gender, string>> = {};
		for (const k of ['m', 'f', 'x'] as const) if (t.byGender?.[k]) g[k] = t.byGender[k];
		out.byGender = g;
	}
	if (t.addDays) out.addDays = Number(t.addDays);
	if (t.dateFormat) out.dateFormat = t.dateFormat;
	if (t.case && t.case !== 'nom') {
		out.case = t.case;
		if (t.declineAs && t.declineAs !== 'name') out.declineAs = t.declineAs;
	}
	if (t.words) {
		out.words = t.words;
		if (t.currency) out.currency = t.currency;
	}
	if (t.nameFormat && t.nameFormat !== 'full') out.nameFormat = t.nameFormat;
	if (t.possessive) out.possessive = true;
	if (t.letter) out.letter = t.letter;
	return Object.keys(out).length ? out : undefined;
}

export function sameTransform(a: Transform | undefined, b: Transform | undefined): boolean {
	return JSON.stringify(cleanTransform(a) ?? {}) === JSON.stringify(cleanTransform(b) ?? {});
}

/** Short human description in the interface language, e.g. «родовий · І.П. ПРІЗВИЩЕ». */
export function describeTransform(t: T, tr: Transform | undefined | null): string {
	if (!tr || isIdentity(tr)) return '';
	const parts: string[] = [];
	if (tr.byGender && hasGenderChoice(tr))
		parts.push(
			t('tf.genderShort', {
				choices: (['m', 'f', 'x'] as const)
					.map((k) => tr.byGender?.[k])
					.filter(Boolean)
					.join('/')
			})
		);
	if (tr.words) parts.push(t(`tf.wordsShort.${tr.words}`) + (tr.currency ? ` ${tr.currency}` : ''));
	if (tr.addDays)
		parts.push(t('tf.days', { n: Math.abs(tr.addDays), sign: tr.addDays > 0 ? '+' : '−' }));
	if (tr.dateFormat) parts.push(DATE_FORMATS.find((x) => x.id === tr.dateFormat)?.example ?? '');
	if (tr.case && tr.case !== 'nom') parts.push(t(`tf.case.${tr.case}`));
	if (tr.nameFormat && tr.nameFormat !== 'full') parts.push(t(`tf.name.${tr.nameFormat}`));
	if (tr.possessive) parts.push('’s');
	if (tr.letter) parts.push(t(`tf.letter.${tr.letter}`));
	return parts.filter(Boolean).join(' · ');
}

/* ---------- dates ---------- */

const MONTHS_GEN = [
	'січня',
	'лютого',
	'березня',
	'квітня',
	'травня',
	'червня',
	'липня',
	'серпня',
	'вересня',
	'жовтня',
	'листопада',
	'грудня'
];

const MONTHS_EN = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
];

/** English month by full name or its first three letters. */
function monthEn(word: string): number {
	const w = word.toLowerCase().replace(/\.$/, '');
	return MONTHS_EN.findIndex(
		(m) => m.toLowerCase() === w || (w.length === 3 && m.toLowerCase().startsWith(w))
	);
}

/**
 * Parse a date: `dd.mm.yyyy` (also `/` or `-`), ISO `yyyy-mm-dd`, `«05» серпня 2026 року`,
 * `5 August 2026`, `August 5, 2026`.
 */
export function parseDate(s: string): Date | null {
	const t = s.trim();
	let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
	if (m) return makeDate(+m[1], +m[2], +m[3]);
	m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:\s*(?:р\.|року))?$/);
	if (m) return makeDate(+m[3], +m[2], +m[1]);
	m = t.match(/^(\d{1,2})\s+([A-Za-z]+\.?),?\s+(\d{4})$/);
	if (m && monthEn(m[2]) >= 0) return makeDate(+m[3], monthEn(m[2]) + 1, +m[1]);
	m = t.match(/^([A-Za-z]+\.?)\s+(\d{1,2}),?\s+(\d{4})$/);
	if (m && monthEn(m[1]) >= 0) return makeDate(+m[3], monthEn(m[1]) + 1, +m[2]);
	m = t.match(/^«?(\d{1,2})»?\s+(\p{L}+)\s+(\d{4})(?:\s*(?:р\.|року))?$/u);
	if (m) {
		const mi = MONTHS_GEN.indexOf(m[2].toLowerCase());
		if (mi >= 0) return makeDate(+m[3], mi + 1, +m[1]);
	}
	return null;
}

function makeDate(y: number, mo: number, d: number): Date | null {
	const date = new Date(Date.UTC(y, mo - 1, d));
	return date.getUTCMonth() === mo - 1 && date.getUTCDate() === d ? date : null;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function formatDate(d: Date, f: DateFormat = 'short'): string {
	const day = d.getUTCDate();
	const month = d.getUTCMonth();
	const year = d.getUTCFullYear();
	if (f === 'long') return `${day} ${MONTHS_GEN[month]} ${year} року`;
	if (f === 'quoted') return `«${pad(day)}» ${MONTHS_GEN[month]} ${year} року`;
	if (f === 'iso') return `${year}-${pad(month + 1)}-${pad(day)}`;
	if (f === 'longEn') return `${day} ${MONTHS_EN[month]} ${year}`;
	if (f === 'usEn') return `${MONTHS_EN[month]} ${day}, ${year}`;
	return `${pad(day)}.${pad(month + 1)}.${year}`;
}

/** Date shift + format. A value that is not a date passes unchanged. */
export function applyDate(value: string, t: Transform): string {
	if (!t.addDays && !t.dateFormat) return value;
	const d = parseDate(value);
	if (!d) return value;
	if (t.addDays) d.setUTCDate(d.getUTCDate() + Number(t.addDays));
	return formatDate(d, t.dateFormat ?? dateStyleOf(value));
}

/** The style a date is written in («+10 днів» on `2026-08-05` stays ISO; a picked date matches the sample). */
export function dateStyleOf(value: string): DateFormat {
	const v = value.trim();
	if (/^«/.test(v)) return 'quoted';
	if (/^\d{4}-/.test(v)) return 'iso';
	if (/^[A-Za-z]/.test(v)) return 'usEn';
	if (/[A-Za-z]{3,}/.test(v)) return 'longEn';
	if (/\p{L}{3,}/u.test(v)) return 'long';
	return 'short';
}

/* ---------- names ---------- */

export type NameRole = 'family' | 'given' | 'middle' | 'patronymic' | 'initials';
export interface NameToken {
	role: NameRole;
	text: string;
}

const PATRONYMIC_RE = /(ович|евич|йович|ївна|івна|овна|ична|інічна|ьович)$/i;
const WORD_RE = /^[\p{L}'’ʼ-]+$/u;
const INITIALS_RE = /^(\p{Lu}\.\s*){1,2}$/u;

const isUpperWord = (w: string) => w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase();
const LATIN_RE = /^[A-Za-zÀ-ÿ'’-]+$/;

/**
 * Split a full name into roles, keeping the original order. A fully upper-cased word is the
 * surname. Otherwise, Latin-script names follow English order (Given [Middle…] Family);
 * Cyrillic ones the Ukrainian rules: «Прізвище Ім’я По батькові» (3 words with a patronymic
 * last), «Ім’я По батькові Прізвище», «Ім’я Прізвище». Null for text that is not a name.
 */
export function parseName(s: string): NameToken[] | null {
	const words = s.trim().split(/\s+/).filter(Boolean);
	if (!words.length || words.length > 4) return null;
	if (!words.every((w) => WORD_RE.test(w) || INITIALS_RE.test(w))) return null;
	const lettered = words.filter((w) => !INITIALS_RE.test(w));
	if (!lettered.length || lettered.length > 3) return null;

	const roles = new Map<string, NameRole>();
	const upper = lettered.find(isUpperWord);
	if (lettered.every((w) => LATIN_RE.test(w))) {
		const family = upper ?? (lettered.length > 1 ? lettered[lettered.length - 1] : lettered[0]);
		const rest = lettered.filter((w) => w !== family);
		roles.set(family, 'family');
		for (const [i, w] of rest.entries()) roles.set(w, i === 0 ? 'given' : 'middle');
	} else if (upper) {
		roles.set(upper, 'family');
		const rest = lettered.filter((w) => w !== upper);
		if (rest[0]) roles.set(rest[0], 'given');
		if (rest[1]) roles.set(rest[1], 'patronymic');
	} else if (lettered.length === 3) {
		if (PATRONYMIC_RE.test(lettered[1]) && !PATRONYMIC_RE.test(lettered[2])) {
			roles.set(lettered[0], 'given').set(lettered[1], 'patronymic').set(lettered[2], 'family');
		} else {
			roles.set(lettered[0], 'family').set(lettered[1], 'given').set(lettered[2], 'patronymic');
		}
	} else if (lettered.length === 2) {
		if (PATRONYMIC_RE.test(lettered[1]))
			roles.set(lettered[0], 'given').set(lettered[1], 'patronymic');
		else roles.set(lettered[0], 'given').set(lettered[1], 'family');
	} else {
		roles.set(lettered[0], 'family');
	}
	return words.map((w) => ({
		role: INITIALS_RE.test(w) ? 'initials' : (roles.get(w) ?? 'family'),
		text: w
	}));
}

const initial = (w: string | undefined) => (w ? `${w.charAt(0).toUpperCase()}.` : '');

/** Re-arrange parsed name tokens into the requested format. */
export function formatName(tokens: NameToken[], f: NameFormat): string {
	const get = (r: NameRole) => tokens.find((t) => t.role === r)?.text;
	const family = (get('family') ?? '').toUpperCase();
	const inits =
		get('initials')?.replace(/\s+/g, '') ?? `${initial(get('given'))}${initial(get('patronymic'))}`;
	const asWritten = get('family') ?? '';
	// middle names and patronymics, in order
	const middles = tokens
		.filter((t) => t.role === 'middle' || t.role === 'patronymic')
		.map((t) => t.text);
	switch (f) {
		case 'givenFamily':
			return [get('given'), asWritten].filter(Boolean).join(' ');
		case 'initialFamily': {
			const inits = [get('given'), ...middles].filter(Boolean).map((w) => initial(w));
			return [...(inits.length ? inits : [get('initials')]), asWritten].filter(Boolean).join(' ');
		}
		case 'familyCommaGiven': {
			const rest = [get('given'), ...middles].filter(Boolean).join(' ');
			return rest ? `${asWritten}, ${rest}` : asWritten;
		}
		case 'family':
			return asWritten;
		case 'surnameFull':
			return [family, get('given'), get('patronymic')].filter(Boolean).join(' ');
		case 'givenSurname':
			return [get('given') ?? inits, family].filter(Boolean).join(' ');
		case 'initialsSurname':
			return [inits, family].filter(Boolean).join(' ');
		case 'surnameInitials':
			return [family, inits].filter(Boolean).join(' ');
		case 'surname':
			return family;
		default:
			return tokens.map((t) => t.text).join(' ');
	}
}

/** English possessive: “Emily Carter’s”, “James’s”. */
export function possessive(value: string): string {
	const v = value.trimEnd();
	return v ? `${v}’s` : v;
}

/* ---------- gender ---------- */

const GENDER_WORDS: Record<Gender, string[]> = {
	m: [
		'm',
		'male',
		'man',
		'mr',
		'he',
		'him',
		'his',
		'masculine',
		'ч',
		'чол',
		'чоловік',
		'чоловіча',
		'чоловічий',
		'він',
		'пан'
	],
	f: [
		'f',
		'female',
		'woman',
		'ms',
		'mrs',
		'miss',
		'she',
		'her',
		'feminine',
		'ж',
		'жін',
		'жінка',
		'жіноча',
		'жіночий',
		'вона',
		'пані'
	],
	x: [
		'x',
		'they',
		'them',
		'mx',
		'other',
		'non-binary',
		'nonbinary',
		'neutral',
		'інша',
		'інше',
		'вони'
	]
};

/** The gender a value names (a “Gender” field’s m/f/x, or words like “female”, «жінка»). */
export function parseGender(value: string): Gender | null {
	const v = value.trim().toLowerCase().replace(/\.$/, '');
	for (const g of ['m', 'f', 'x'] as const) if (GENDER_WORDS[g].includes(v)) return g;
	return null;
}

/** The text for a gender; unknown gender → the neutral text, else “he/she” style both. */
export function pickByGender(choices: Partial<Record<Gender, string>>, g: Gender | null): string {
	if (g && choices[g] !== undefined && choices[g] !== '') return choices[g] as string;
	if (choices.x) return choices.x;
	return [choices.m, choices.f].filter(Boolean).join('/');
}

export function applyLetter(value: string, l: LetterCase | undefined): string {
	if (l === 'upper') return value.toUpperCase();
	if (l === 'lower') return value.toLowerCase();
	if (l === 'capitalize') return value.charAt(0).toUpperCase() + value.slice(1);
	return value;
}

/** Replace `{Field label}` in a file-name pattern. */
export function fillPattern(pattern: string, byLabel: Record<string, string>): string {
	return pattern.replace(/\{([^{}]+)\}/g, (_, label: string) => byLabel[label.trim()] ?? '').trim();
}
