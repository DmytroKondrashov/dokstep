import JSZip from 'jszip';
import { addMarks, findOccurrences } from '#lib/editor.js';
import type { Lang } from '#lib/i18n/translate.js';
import type { DirectoryLink, DocFormat, DocPreview, Field, Step, Transform } from '#lib/types.js';
import { addDocument, createWorkflow, newId, saveWorkflow } from './db.ts';
import { FORMATS, documentPreview } from './documents.ts';

/**
 * Demo process, one per interface language: «Прийняття на роботу» (application → hiring
 * order → employment contract) and "Employee onboarding" (offer letter → contract →
 * welcome email). The example documents are generated here, highlighted like real
 * examples: yellow = typed on this step, green = taken from an earlier step.
 */

type Seg = string | { t: string; hl: 'yellow' | 'green' };
interface Para {
	segs: Seg[];
	align?: 'center' | 'right' | 'both';
	b?: boolean;
	/** Left indent in cm (address block of an application). */
	indent?: number;
	firstLine?: boolean;
}

const y = (t: string): Seg => ({ t, hl: 'yellow' });
const g = (t: string): Seg => ({ t, hl: 'green' });
const p = (segs: Seg[], opts: Omit<Para, 'segs'> = {}): Para => ({ segs, ...opts });
const blank = (): Para => ({ segs: [] });

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function runXml(text: string, b: boolean, hl?: string) {
	const rPr =
		'<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>' +
		(b ? '<w:b/>' : '') +
		(hl ? `<w:highlight w:val="${hl}"/>` : '') +
		'<w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr>';
	const body = text
		.split('\t')
		.map((chunk) => (chunk ? `<w:t xml:space="preserve">${esc(chunk)}</w:t>` : ''))
		.join('<w:tab/>');
	return `<w:r>${rPr}${body}</w:r>`;
}

function paraXml(para: Para) {
	const pPr =
		'<w:pPr><w:spacing w:after="0" w:line="276" w:lineRule="auto"/>' +
		(para.indent || para.firstLine
			? `<w:ind${para.indent ? ` w:left="${Math.round(para.indent * 567)}"` : ''}${para.firstLine ? ' w:firstLine="709"' : ''}/>`
			: '') +
		(para.align ? `<w:jc w:val="${para.align}"/>` : '') +
		'</w:pPr>';
	const runs = para.segs
		.map((s) => (typeof s === 'string' ? runXml(s, !!para.b) : runXml(s.t, !!para.b, s.hl)))
		.join('');
	return `<w:p>${pPr}${runs}</w:p>`;
}

async function makeDocx(paras: Para[]): Promise<Uint8Array> {
	const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
	const zip = new JSZip();
	zip.file(
		'[Content_Types].xml',
		'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
	);
	zip.file(
		'_rels/.rels',
		'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
	);
	// A4, margins 3 / 1.5 / 2 / 2 cm (ДСТУ 4163)
	const sect =
		'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="851" w:bottom="1134" w:left="1701" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>';
	zip.file(
		'word/document.xml',
		`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}"><w:body>${paras.map(paraXml).join('')}${sect}</w:body></w:document>`
	);
	return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/* ---------- content ---------- */

interface FieldSpec {
	key: string;
	label: string;
	kind?: 'date' | 'number' | 'gender';
	required?: boolean;
	autoNumber?: boolean;
	directory?: DirectoryLink;
	example: string;
	multiline?: boolean;
	defaultFrom?: { key: string; transform?: Transform };
}
interface MarkSpec {
	text: string;
	key: string;
	transform?: Transform;
}
interface StepSpec {
	name: string;
	/** A .docx built from `paras`, or a .txt file made of `lines`. */
	doc: { name: string; outputName: string; paras: Para[]; lines?: string[] };
	fields: FieldSpec[];
	marks: MarkSpec[];
}

const STEPS_UK: StepSpec[] = [
	{
		name: 'Заява про прийняття на роботу',
		doc: {
			name: 'Заява Петренко',
			outputName: 'Заява про прийняття на роботу {ПІБ працівника}',
			paras: [
				p(['Директору ТОВ «', y('Світанок'), '»'], { indent: 9 }),
				p([y('Мельнику Андрію Петровичу')], { indent: 9 }),
				p([y('Петренко Олени Іванівни')], { indent: 9 }),
				p(['адреса: ', y('м. Львів, вул. Зелена, 12, кв. 5')], { indent: 9 }),
				blank(),
				p(['ЗАЯВА'], { align: 'center', b: true }),
				blank(),
				p(['Прошу прийняти мене на посаду ', y('бухгалтера'), ' з ', y('01.12.2026'), '.'], {
					align: 'both',
					firstLine: true
				}),
				blank(),
				p([y('20.11.2026'), '\t\t\t\t\t\t\t', y('Олена ПЕТРЕНКО')])
			]
		},
		fields: [
			{
				key: 'company',
				label: 'Назва підприємства',
				example: 'Світанок',
				directory: { kind: 'org', role: 'Підприємство', attr: 'name' }
			},
			{
				key: 'director',
				label: 'Директор (ПІБ)',
				example: 'Мельник Андрій Петрович',
				directory: { kind: 'person', role: 'Директор', attr: 'name' }
			},
			{
				key: 'employee',
				label: 'ПІБ працівника',
				example: 'Петренко Олена Іванівна',
				required: true,
				directory: { kind: 'person', role: 'Працівник', attr: 'name' }
			},
			{
				key: 'address',
				label: 'Адреса працівника',
				example: 'м. Львів, вул. Зелена, 12, кв. 5',
				directory: { kind: 'person', role: 'Працівник', attr: 'address' }
			},
			{
				key: 'position',
				label: 'Посада',
				example: 'бухгалтер',
				required: true,
				directory: { kind: 'person', role: 'Працівник', attr: 'position' }
			},
			{
				key: 'start',
				label: 'Дата початку роботи',
				example: '01.12.2026',
				kind: 'date',
				required: true
			},
			{ key: 'appDate', label: 'Дата заяви', example: '20.11.2026', kind: 'date' }
		],
		marks: [
			{ text: 'Світанок', key: 'company' },
			{ text: 'Мельнику Андрію Петровичу', key: 'director', transform: { case: 'dat' } },
			{ text: 'Петренко Олени Іванівни', key: 'employee', transform: { case: 'gen' } },
			{ text: 'Олена ПЕТРЕНКО', key: 'employee', transform: { nameFormat: 'givenSurname' } },
			{ text: 'м. Львів, вул. Зелена, 12, кв. 5', key: 'address' },
			{ text: 'бухгалтера', key: 'position', transform: { case: 'gen', declineAs: 'appointment' } },
			{ text: '01.12.2026', key: 'start' },
			{ text: '20.11.2026', key: 'appDate' }
		]
	},
	{
		name: 'Наказ про прийняття на роботу',
		doc: {
			name: 'Наказ 45-к',
			outputName: 'Наказ {Номер наказу} про прийняття {ПІБ працівника}',
			paras: [
				p(['ТОВАРИСТВО З ОБМЕЖЕНОЮ ВІДПОВІДАЛЬНІСТЮ «', g('СВІТАНОК'), '»'], {
					align: 'center',
					b: true
				}),
				blank(),
				p(['НАКАЗ'], { align: 'center', b: true }),
				blank(),
				p([y('21.11.2026'), '\t\t\t\tм. Львів\t\t\t\t№ ', y('45-к')]),
				blank(),
				p(['Про прийняття на роботу'], { b: true }),
				blank(),
				p(['ПРИЙНЯТИ:']),
				p(
					[
						g('ПЕТРЕНКО Олену Іванівну'),
						' на посаду ',
						g('бухгалтера'),
						' з ',
						g('01.12.2026'),
						' з посадовим окладом ',
						y('18 000'),
						' (',
						y('вісімнадцять тисяч'),
						') грн на місяць та випробувальним терміном ',
						y('3 місяці'),
						'.'
					],
					{ align: 'both', firstLine: true }
				),
				p(['Підстава: заява ', g('ПЕТРЕНКО О.І.'), ' від ', g('20.11.2026'), '.'], {
					firstLine: true
				}),
				blank(),
				p(['Директор\t\t\t\t\t\t\t', g('Андрій МЕЛЬНИК')]),
				blank(),
				p(['З наказом ', g('ознайомлена'), '\t\t\t\t\t\t', g('Олена ПЕТРЕНКО')])
			]
		},
		fields: [
			{
				key: 'orderDate',
				kind: 'date',
				label: 'Дата наказу',
				example: '21.11.2026',
				defaultFrom: { key: 'appDate', transform: { addDays: 1 } }
			},
			{ key: 'orderNo', label: 'Номер наказу', example: '45-к', autoNumber: true },
			{ key: 'salary', label: 'Посадовий оклад, грн', example: '18 000', kind: 'number' },
			{ key: 'probation', label: 'Випробувальний термін', example: '3 місяці' }
		],
		marks: [
			{ text: 'СВІТАНОК', key: 'company', transform: { letter: 'upper' } },
			{
				text: 'ПЕТРЕНКО Олену Іванівну',
				key: 'employee',
				transform: { case: 'acc', nameFormat: 'surnameFull' }
			},
			{ text: 'ПЕТРЕНКО О.І.', key: 'employee', transform: { nameFormat: 'surnameInitials' } },
			{ text: 'Андрій МЕЛЬНИК', key: 'director', transform: { nameFormat: 'givenSurname' } },
			{ text: 'Олена ПЕТРЕНКО', key: 'employee', transform: { nameFormat: 'givenSurname' } },
			{ text: 'бухгалтера', key: 'position', transform: { case: 'gen', declineAs: 'appointment' } },
			{ text: '01.12.2026', key: 'start' },
			{ text: '20.11.2026', key: 'appDate' },
			{ text: '21.11.2026', key: 'orderDate' },
			{ text: '45-к', key: 'orderNo' },
			{ text: '18 000', key: 'salary' },
			{ text: 'вісімнадцять тисяч', key: 'salary', transform: { words: 'uk' } },
			{ text: '3 місяці', key: 'probation' },
			// the employee's gender is detected from the Ukrainian name
			{
				text: 'ознайомлена',
				key: 'employee',
				transform: { byGender: { m: 'ознайомлений', f: 'ознайомлена' } }
			}
		]
	},
	{
		name: 'Трудовий договір',
		doc: {
			name: 'Трудовий договір 45',
			outputName: 'Трудовий договір № {Номер договору} {ПІБ працівника}',
			paras: [
				p(['ТРУДОВИЙ ДОГОВІР № ', y('45')], { align: 'center', b: true }),
				blank(),
				p(['м. Львів\t\t\t\t\t\t\t\t', y('21.11.2026')]),
				blank(),
				p(
					[
						'ТОВ «',
						g('Світанок'),
						'» в особі директора ',
						g('Мельника Андрія Петровича'),
						', що діє на підставі Статуту (далі — Роботодавець), та ',
						g('Петренко Олена Іванівна'),
						' (далі — Працівник) уклали цей договір про таке:'
					],
					{ align: 'both', firstLine: true }
				),
				p(['1. Працівник приймається на посаду ', g('бухгалтера'), ' з ', g('01.12.2026'), '.'], {
					firstLine: true
				}),
				p(['2. Посадовий оклад становить ', g('18 000'), ' грн на місяць.'], { firstLine: true }),
				p(['3. Випробувальний термін — ', g('3 місяці'), '.'], { firstLine: true }),
				p(['4. Договір укладено на невизначений строк.'], { firstLine: true }),
				blank(),
				p(['Роботодавець: ТОВ «', g('Світанок'), '»']),
				p(['Директор ____________ ', g('Андрій МЕЛЬНИК')]),
				blank(),
				p(['Працівник: ', g('Петренко Олена Іванівна')]),
				p(['Адреса: ', g('м. Львів, вул. Зелена, 12, кв. 5')]),
				p(['____________ ', g('Олена ПЕТРЕНКО')])
			]
		},
		fields: [
			{ key: 'contractNo', label: 'Номер договору', example: '45', autoNumber: true },
			{
				key: 'contractDate',
				kind: 'date',
				label: 'Дата договору',
				example: '21.11.2026',
				defaultFrom: { key: 'orderDate' }
			}
		],
		marks: [
			{ text: 'Світанок', key: 'company' },
			{ text: 'Мельника Андрія Петровича', key: 'director', transform: { case: 'gen' } },
			{ text: 'Петренко Олена Іванівна', key: 'employee' },
			{ text: 'Андрій МЕЛЬНИК', key: 'director', transform: { nameFormat: 'givenSurname' } },
			{ text: 'Олена ПЕТРЕНКО', key: 'employee', transform: { nameFormat: 'givenSurname' } },
			{ text: 'м. Львів, вул. Зелена, 12, кв. 5', key: 'address' },
			{ text: 'бухгалтера', key: 'position', transform: { case: 'gen', declineAs: 'appointment' } },
			{ text: '01.12.2026', key: 'start' },
			{ text: '18 000', key: 'salary' },
			{ text: '3 місяці', key: 'probation' },
			{ text: '21.11.2026', key: 'contractDate' },
			{ text: '45', key: 'contractNo' }
		]
	}
];

/* English demo: an onboarding flow that uses no Ukrainian-only features. */
const STEPS_EN: StepSpec[] = [
	{
		name: 'Job offer letter',
		doc: {
			name: 'Offer letter Carter',
			outputName: 'Offer letter {Candidate name}',
			paras: [
				p([y('Brightwater Ltd')], { align: 'center', b: true }),
				blank(),
				p([y('20 November 2026')], { align: 'right' }),
				blank(),
				p(['Dear ', y('Emily Carter'), ',']),
				blank(),
				p(
					[
						'We are pleased to offer you the position of ',
						y('Junior Accountant'),
						' at ',
						y('Brightwater Ltd'),
						', starting on ',
						y('1 December 2026'),
						', with an annual salary of ',
						y('£32,000'),
						'.'
					],
					{ align: 'both' }
				),
				p(['Please confirm your acceptance by replying to this letter.'], { align: 'both' }),
				blank(),
				p(['Yours sincerely,']),
				p([y('Daniel Hughes')]),
				p(['Head of Finance'])
			]
		},
		fields: [
			{
				key: 'company',
				label: 'Company',
				example: 'Brightwater Ltd',
				directory: { kind: 'org', role: 'Company', attr: 'name' }
			},
			{ key: 'offerDate', label: 'Offer date', example: '20 November 2026', kind: 'date' },
			{
				key: 'candidate',
				label: 'Candidate name',
				example: 'Emily Carter',
				required: true,
				directory: { kind: 'person', role: 'Candidate', attr: 'name' }
			},
			{
				key: 'position',
				label: 'Position',
				example: 'Junior Accountant',
				required: true,
				directory: { kind: 'person', role: 'Candidate', attr: 'position' }
			},
			{
				key: 'start',
				label: 'Start date',
				example: '1 December 2026',
				kind: 'date',
				required: true
			},
			{ key: 'salary', label: 'Annual salary', example: '£32,000', kind: 'number' },
			{
				key: 'manager',
				label: 'Manager',
				example: 'Daniel Hughes',
				directory: { kind: 'person', role: 'Manager', attr: 'name' }
			},
			{ key: 'gender', label: 'Candidate gender', example: 'f', kind: 'gender' }
		],
		marks: [
			{ text: 'Brightwater Ltd', key: 'company' },
			{ text: '20 November 2026', key: 'offerDate' },
			{ text: 'Emily Carter', key: 'candidate' },
			{ text: 'Junior Accountant', key: 'position' },
			{ text: '1 December 2026', key: 'start' },
			{ text: '£32,000', key: 'salary' },
			{ text: 'Daniel Hughes', key: 'manager' }
		]
	},
	{
		name: 'Employment contract',
		doc: {
			name: 'Contract EC-045',
			outputName: 'Employment contract {Contract number} {Candidate name}',
			paras: [
				p(['EMPLOYMENT CONTRACT No. ', y('EC-045')], { align: 'center', b: true }),
				blank(),
				p(
					[
						'This contract is made on ',
						y('23 November 2026'),
						' between ',
						g('BRIGHTWATER LTD'),
						' (the Employer) and ',
						g('Emily Carter'),
						' (the Employee).'
					],
					{ align: 'both' }
				),
				p([
					'1. The Employee is employed as ',
					g('Junior Accountant'),
					' from ',
					g('1 December 2026'),
					'.'
				]),
				p([
					'2. The annual salary is ',
					g('£32,000'),
					' (',
					g('thirty-two thousand pounds'),
					'), paid monthly.'
				]),
				p(['3. The probation period is ', y('3 months'), '.']),
				p(['4. The Employee confirms that ', g('she'), ' has read and accepted this contract.']),
				blank(),
				p(['Signed for the Employer: ', g('Daniel Hughes')]),
				p(['Signed by the Employee: ', g('Emily Carter')])
			]
		},
		fields: [
			{ key: 'contractNo', label: 'Contract number', example: 'EC-045', autoNumber: true },
			{
				key: 'contractDate',
				kind: 'date',
				label: 'Contract date',
				example: '23 November 2026',
				defaultFrom: { key: 'offerDate', transform: { addDays: 3 } }
			},
			{ key: 'probation', label: 'Probation period', example: '3 months' }
		],
		marks: [
			{ text: 'EC-045', key: 'contractNo' },
			{ text: '23 November 2026', key: 'contractDate' },
			{ text: 'BRIGHTWATER LTD', key: 'company', transform: { letter: 'upper' } },
			{ text: 'Emily Carter', key: 'candidate' },
			{ text: 'Junior Accountant', key: 'position' },
			{ text: '1 December 2026', key: 'start' },
			{ text: '£32,000', key: 'salary' },
			{ text: '3 months', key: 'probation' },
			{ text: 'Daniel Hughes', key: 'manager' },
			{
				text: 'thirty-two thousand pounds',
				key: 'salary',
				transform: { words: 'en', currency: 'GBP' }
			},
			{ text: 'she', key: 'gender', transform: { byGender: { m: 'he', f: 'she', x: 'they' } } }
		]
	},
	{
		name: 'Welcome email',
		doc: {
			name: 'Welcome email',
			outputName: 'Welcome email {Candidate name}',
			paras: [],
			lines: [
				'Subject: Welcome to Brightwater Ltd, Emily Carter!',
				'',
				'Hi Emily Carter,',
				'',
				'Welcome to the team! Your first day is December 1, 2026.',
				'Your manager, Daniel Hughes, will meet you at reception at 9:00.',
				'',
				'Best regards,',
				'HR team',
				''
			]
		},
		fields: [],
		marks: [
			{ text: 'Brightwater Ltd', key: 'company' },
			{ text: 'Emily Carter', key: 'candidate' },
			{ text: 'December 1, 2026', key: 'start', transform: { dateFormat: 'usEn' } },
			{ text: 'Daniel Hughes', key: 'manager' }
		]
	}
];

/** The demo in each interface language. */
const DEMOS: Record<Lang, { name: string; description: string; steps: StepSpec[] }> = {
	uk: {
		name: 'Прийняття на роботу (приклад)',
		description:
			'Приклад: заява → наказ → трудовий договір. Жовте вводиться, зелене береться з попередніх кроків.',
		steps: STEPS_UK
	},
	en: {
		name: 'Employee onboarding (example)',
		description:
			'Example: offer letter → employment contract → welcome email. Yellow is typed in, green comes from earlier steps.',
		steps: STEPS_EN
	}
};

export const DEMO_NAME = DEMOS.uk.name;

export interface DemoDoc {
	stepIndex: number;
	name: string;
	format: DocFormat;
	data: Uint8Array;
	preview: DocPreview;
}

/** Build the demo's documents and steps; `docId` names each document (DB id or a test id). */
export async function buildDemo(lang: Lang, docId: (d: DemoDoc) => string) {
	const ids = new Map<string, string>();
	const fieldId = (key: string) => {
		if (!ids.has(key)) ids.set(key, newId());
		return ids.get(key)!;
	};
	const steps: Step[] = [];
	const previews: Record<string, DocPreview> = {};
	for (const [stepIndex, spec] of DEMOS[lang].steps.entries()) {
		const format: DocFormat = spec.doc.lines ? 'txt' : 'docx';
		const data = spec.doc.lines
			? new TextEncoder().encode(spec.doc.lines.join('\r\n'))
			: await makeDocx(spec.doc.paras);
		const preview = await documentPreview(format, data);
		const id = docId({ stepIndex, name: spec.doc.name, format, data, preview });
		previews[id] = preview;
		const step: Step = {
			id: newId(),
			name: spec.name,
			docs: [{ id, name: spec.doc.name, format, outputName: spec.doc.outputName }],
			fields: spec.fields.map(
				(f): Field => ({
					id: fieldId(f.key),
					label: f.label,
					example: f.example,
					...(f.kind ? { kind: f.kind } : {}),
					...(f.required ? { required: true } : {}),
					...(f.autoNumber ? { autoNumber: true } : {}),
					...(f.directory ? { directory: f.directory } : {}),
					...(f.multiline ? { multiline: true } : {}),
					defaultFrom: f.defaultFrom
						? { fieldId: fieldId(f.defaultFrom.key), transform: f.defaultFrom.transform }
						: null
				})
			),
			marks: []
		};
		for (const m of spec.marks) {
			const ranges = findOccurrences(step, previews, m.text);
			if (!ranges.length) throw new Error(`Demo: «${m.text}» not found in «${spec.doc.name}»`);
			addMarks(step, ranges, fieldId(m.key), m.transform);
		}
		steps.push(step);
	}
	return { steps, previews, fieldIds: Object.fromEntries(ids) };
}

/** Create the demo workflow (in the interface language) in the database; returns its id. */
export async function createDemoWorkflow(lang: Lang = 'uk'): Promise<string> {
	const demo = DEMOS[lang];
	const wf = createWorkflow(demo.name, demo.description, { steps: [] });
	const { steps } = await buildDemo(lang, (d) =>
		addDocument(wf.id, `${d.name}${FORMATS[d.format].ext}`, d.data, d.preview)
	);
	saveWorkflow(wf.id, { name: wf.name, description: wf.description, steps }, 0);
	return wf.id;
}
