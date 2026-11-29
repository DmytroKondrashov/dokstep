import { describe, expect, it } from 'vitest';
import { buildDemo } from '../src/lib/server/demo.ts';
import { documentPreview, fillDocument } from '../src/lib/server/documents.ts';
import { fillDocx } from '../src/lib/server/docx/fill.ts';
import { buildPreview } from '../src/lib/server/docx/preview.ts';
import { resolveFields } from '../src/lib/server/engine.ts';
import { applyTransform } from '../src/lib/server/transform.ts';

describe('demo workflow «Прийняття на роботу»', () => {
	it('fills every document with new data, declined and formatted', async () => {
		const data: Record<string, Uint8Array> = {};
		const { steps, fieldIds } = await buildDemo('uk', (d) => {
			data[`doc${d.stepIndex}`] = d.data;
			return `doc${d.stepIndex}`;
		});
		expect(steps.map((s) => s.marks.length)).toEqual([8, 14, 14]);

		const values = {
			[fieldIds.company]: 'Веселка',
			[fieldIds.director]: 'Коваль Ірина Олегівна',
			[fieldIds.employee]: 'Шевчук Максим Сергійович',
			[fieldIds.address]: 'м. Київ, вул. Січова, 3',
			[fieldIds.position]: 'менеджер з продажу',
			[fieldIds.start]: '05.01.2027',
			[fieldIds.appDate]: '28.12.2026',
			[fieldIds.orderNo]: '7-к',
			[fieldIds.salary]: '25 000',
			[fieldIds.probation]: '1 місяць',
			[fieldIds.contractNo]: '7'
		};
		const resolved = await resolveFields(steps, values);
		expect(resolved[fieldIds.orderDate]).toBe('29.12.2026'); // заява + 1 день
		expect(resolved[fieldIds.contractDate]).toBe('29.12.2026'); // = дата наказу

		const texts: string[] = [];
		for (const step of steps) {
			const doc = step.docs[0];
			const reps = await Promise.all(
				step.marks.map(async (m) => ({
					para: m.para,
					start: m.start,
					end: m.end,
					value: await applyTransform(resolved[m.fieldId], m.transform)
				}))
			);
			const out = await buildPreview(await fillDocx(data[doc.id], reps));
			texts.push(Object.values(out.text).join('\n'));
		}
		const [zayava, nakaz, dogovir] = texts;
		expect(zayava).toContain('Директору ТОВ «Веселка»');
		expect(zayava).toContain('Коваль Ірині Олегівні');
		expect(zayava).toContain('Шевчука Максима Сергійовича');
		expect(zayava).toContain('на посаду менеджера з продажу з 05.01.2027.');
		expect(zayava).toContain('Максим ШЕВЧУК');
		expect(nakaz).toContain('«ВЕСЕЛКА»');
		expect(nakaz).toContain('29.12.2026\t\t\t\tм. Львів\t\t\t\t№ 7-к');
		expect(nakaz).toContain('ШЕВЧУКА Максима Сергійовича на посаду менеджера з продажу');
		expect(nakaz).toContain('заява ШЕВЧУК М.С. від 28.12.2026.');
		expect(nakaz).toContain('Ірина КОВАЛЬ');
		expect(nakaz).toContain('окладом 25 000 (двадцять п’ять тисяч) грн');
		expect(nakaz).toContain('З наказом ознайомлений'); // Шевчук Максим — masculine, from the name
		expect(dogovir).toContain('ТРУДОВИЙ ДОГОВІР № 7');
		expect(dogovir).toContain('в особі директора Коваль Ірини Олегівни');
		for (const t of texts) expect(t).not.toMatch(/Петренк|Мельник|Світанок|СВІТАНОК|бухгалтер/);
	});
});

describe('English demo «Employee onboarding»', () => {
	it('fills the letter, contract and welcome email with new data', async () => {
		const data: Record<string, { bytes: Uint8Array; format: 'docx' | 'txt' }> = {};
		const { steps, fieldIds } = await buildDemo('en', (d) => {
			data[`doc${d.stepIndex}`] = { bytes: d.data, format: d.format };
			return `doc${d.stepIndex}`;
		});
		expect(steps.map((s) => s.docs[0].format)).toEqual(['docx', 'docx', 'txt']);
		const values = {
			[fieldIds.company]: 'Northwind Trading',
			[fieldIds.offerDate]: '28 December 2026',
			[fieldIds.candidate]: 'James Patel',
			[fieldIds.position]: 'Sales Manager',
			[fieldIds.start]: '11 January 2027',
			[fieldIds.salary]: '£41,500',
			[fieldIds.manager]: 'Laura Bennett',
			[fieldIds.contractNo]: 'EC-101',
			[fieldIds.probation]: '6 months',
			[fieldIds.gender]: 'm'
		};
		const resolved = await resolveFields(steps, values);
		expect(resolved[fieldIds.contractDate]).toBe('31 December 2026'); // offer + 3 days

		const out: string[] = [];
		for (const step of steps) {
			const doc = data[step.docs[0].id];
			const reps = await Promise.all(
				step.marks.map(async (m) => ({
					para: m.para,
					start: m.start,
					end: m.end,
					value: await applyTransform(resolved[m.fieldId], m.transform)
				}))
			);
			const filled = await fillDocument(doc.format, doc.bytes, reps);
			out.push(Object.values((await documentPreview(doc.format, filled)).text).join('\n'));
		}
		const [offer, contract, email] = out;
		expect(offer).toContain('Dear James Patel,');
		expect(offer).toContain(
			'position of Sales Manager at Northwind Trading, starting on 11 January 2027'
		);
		expect(contract).toContain('EMPLOYMENT CONTRACT No. EC-101');
		expect(contract).toContain('made on 31 December 2026 between NORTHWIND TRADING');
		expect(contract).toContain('£41,500 (forty-one thousand five hundred pounds), paid monthly');
		expect(contract).toContain('confirms that he has read');
		expect(email).toContain('Subject: Welcome to Northwind Trading, James Patel!');
		expect(email).toContain('Your first day is January 11, 2027.');
		for (const t of out) expect(t).not.toMatch(/Emily|Carter|Brightwater|BRIGHTWATER|Hughes/);
	});
});
