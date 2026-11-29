import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import {
	attrsFrom,
	cleanAttrs,
	cleanLink,
	matchingEntry,
	rolesOf,
	valuesFrom
} from '../src/lib/directory.ts';
import {
	deleteEntry,
	getEntry,
	getWorkflow,
	listDirectory,
	saveEntry
} from '../src/lib/server/db.ts';
import { createDemoWorkflow } from '../src/lib/server/demo.ts';
import { exportWorkflows, importPackage } from '../src/lib/server/exchange.ts';
import type { DirectoryEntry, Field } from '../src/lib/types.ts';

const unique = () => `Тест ${Math.random().toString(36).slice(2)}`;

describe('directory storage', () => {
	it('saves, lists, updates and deletes entries', () => {
		const name = unique();
		const e = saveEntry({ kind: 'person', attrs: { name, position: 'директор' } });
		expect(listDirectory().some((x) => x.id === e.id)).toBe(true);
		saveEntry({ id: e.id, kind: 'person', attrs: { name, position: 'заступник' } });
		expect(getEntry(e.id)?.attrs.position).toBe('заступник');
		deleteEntry(e.id);
		expect(getEntry(e.id)).toBeNull();
	});

	it('saving the same name again merges into the existing entry', () => {
		const name = unique();
		const a = saveEntry({ kind: 'person', attrs: { name, position: 'директор' } });
		const b = saveEntry({ kind: 'person', attrs: { name: name.toUpperCase(), phone: '123' } });
		expect(b.id).toBe(a.id);
		expect(b.attrs).toMatchObject({ position: 'директор', phone: '123' });
		// a different kind is a different entry
		expect(saveEntry({ kind: 'org', attrs: { name } }).id).not.toBe(a.id);
	});

	it('keeps only known attributes from untrusted input', () => {
		expect(cleanAttrs('org', { name: ' ТОВ ', position: 'x', code: '', head: 5 })).toEqual({
			name: 'ТОВ'
		});
		expect(cleanLink({ kind: 'org', role: 'Фірма', attr: 'rank' })).toBeNull();
		expect(cleanLink({ kind: 'person', role: ' Директор ', attr: 'rank' })).toEqual({
			kind: 'person',
			role: 'Директор',
			attr: 'rank'
		});
	});
});

describe('filling from the directory', () => {
	const f = (id: string, role: string, attr: 'name' | 'position'): Field => ({
		id,
		label: id,
		example: '',
		directory: { kind: 'person', role, attr }
	});
	const fields = [
		f('a', 'Директор', 'name'),
		f('b', 'Працівник', 'name'),
		f('c', 'Директор', 'position')
	];
	const entry: DirectoryEntry = {
		id: 'e1',
		kind: 'person',
		attrs: { name: 'Мельник Андрій Петрович', position: 'директор' },
		updatedAt: ''
	};

	it('groups fields by role and fills them all from one entry', () => {
		const roles = rolesOf(fields);
		expect(roles.map((r) => [r.role, r.fields.map((x) => x.id)])).toEqual([
			['Директор', ['a', 'c']],
			['Працівник', ['b']]
		]);
		const values = valuesFrom(entry, roles[0].fields);
		expect(values).toEqual({ a: 'Мельник Андрій Петрович', c: 'директор' });
		expect(matchingEntry([entry], roles[0], values)?.id).toBe('e1');
		expect(matchingEntry([entry], roles[0], { ...values, c: 'інше' })).toBeUndefined();
		expect(matchingEntry([entry], roles[0], {})).toBeUndefined();
	});

	it('builds an entry from typed values', () => {
		expect(attrsFrom(rolesOf(fields)[0].fields, { a: ' Іван ', c: '' })).toEqual({ name: 'Іван' });
	});
});

describe('directory and exchange files', () => {
	it('links survive export/import, entries never go into the file', async () => {
		const secret = saveEntry({ kind: 'person', attrs: { name: unique(), idCode: '3012345678' } });
		const id = await createDemoWorkflow('uk');
		const pkg = await exportWorkflows([id], true);
		const zip = await JSZip.loadAsync(pkg);
		const manifest = await zip.file('manifest.json')!.async('string');
		expect(manifest).not.toContain('3012345678');
		expect(manifest).not.toContain(secret.attrs.name);

		const res = await importPackage(pkg);
		const copy = getWorkflow(res.workflows[0].id)!;
		const director = copy.steps[0].fields.find((x) => x.label === 'Директор (ПІБ)')!;
		expect(director.directory).toEqual({ kind: 'person', role: 'Директор', attr: 'name' });
	});
});
