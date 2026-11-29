import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeAll, describe, expect, it } from 'vitest';

// Restore replaces ALL data: give this file its own database, away from the other test files.
const DATA = mkdtempSync(join(tmpdir(), 'dokstep-restore-test-'));
process.env.DATA_DIR = DATA;
let db: typeof import('../src/lib/server/db.ts');
let demo: typeof import('../src/lib/server/demo.ts');
beforeAll(async () => {
	db = await import('../src/lib/server/db.ts');
	demo = await import('../src/lib/server/demo.ts');
});

const names = () =>
	db
		.listWorkflows()
		.map((w) => w.name)
		.sort();

describe('restore', () => {
	it('replaces everything with the backup, after saving the current data', async () => {
		const keep = await demo.createDemoWorkflow('en');
		const docId = db.getWorkflow(keep)!.steps[0].docs[0].id;
		const person = db.saveEntry({ kind: 'person', attrs: { name: 'Before Backup' } });
		const backup = db.backupDatabase();
		const later = db.saveEntry({ kind: 'org', attrs: { name: 'After Backup' } });

		await demo.createDemoWorkflow('uk');
		const run = db.createRun(keep, 'made after the backup');
		expect(names()).toEqual(['Employee onboarding (example)', 'Прийняття на роботу (приклад)']);

		const before = new Date().toISOString();
		const res = db.restoreDatabase(backup);
		expect(res.counts).toMatchObject({ workflows: 1, runs: 0 });
		expect(names()).toEqual(['Employee onboarding (example)']);
		expect(db.getRun(run.id)).toBeNull();
		expect(db.getDocumentData(docId)?.data.length).toBeGreaterThan(0);
		// the directory is restored too
		expect(db.getEntry(person.id)?.attrs.name).toBe('Before Backup');
		expect(db.getEntry(later.id)).toBeNull();
		// stamped as changed now, so stale browser drafts are dropped
		expect(db.getWorkflow(keep)!.updatedAt >= before).toBe(true);

		// the data from before the restore is in the safety copy
		const copy = new DatabaseSync(join(DATA, res.safetyCopy), { readOnly: true });
		expect((copy.prepare('SELECT count(*) AS n FROM workflows').get() as { n: number }).n).toBe(2);
		copy.close();
	});

	it('refuses foreign or damaged files and changes nothing', async () => {
		const state = names();
		expect(() => db.restoreDatabase(new TextEncoder().encode('not a database'))).toThrow(
			/не файл резервної копії/
		);

		const dir = mkdtempSync(join(tmpdir(), 'dokstep-foreign-'));
		const other = new DatabaseSync(join(dir, 'other.db'));
		other.exec('CREATE TABLE notes (id TEXT)');
		other.close();
		const foreign = new Uint8Array(
			await import('node:fs').then((fs) => fs.readFileSync(join(dir, 'other.db')))
		);
		expect(() => db.restoreDatabase(foreign)).toThrow(/не файл резервної копії/);

		// a Dokstep backup whose process definition is not valid JSON
		const good = db.backupDatabase();
		const fs = await import('node:fs');
		fs.writeFileSync(join(dir, 'bad.db'), good);
		const bad = new DatabaseSync(join(dir, 'bad.db'));
		bad.exec("UPDATE workflows SET definition = '{broken'");
		bad.close();
		expect(() => db.restoreDatabase(new Uint8Array(fs.readFileSync(join(dir, 'bad.db'))))).toThrow(
			/пошкоджено/
		);

		expect(names()).toEqual(state);
	});

	it('accepts a backup from an older version without the newer columns', async () => {
		const dir = mkdtempSync(join(tmpdir(), 'dokstep-old-'));
		const file = join(dir, 'old.db');
		const old = new DatabaseSync(file);
		old.exec(`
			CREATE TABLE workflows (id TEXT PRIMARY KEY, name TEXT, description TEXT, definition TEXT, created_at TEXT, updated_at TEXT);
			CREATE TABLE documents (id TEXT PRIMARY KEY, workflow_id TEXT, name TEXT, data BLOB, preview TEXT, created_at TEXT);
			CREATE TABLE runs (id TEXT PRIMARY KEY, workflow_id TEXT, name TEXT, "values" TEXT, created_at TEXT, updated_at TEXT);
			INSERT INTO workflows VALUES ('w1', 'Old process', '', '{"steps":[]}', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
			INSERT INTO runs VALUES ('r1', 'w1', 'Old case', '{"a":"b"}', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
		`);
		old.close();
		db.saveEntry({ kind: 'person', attrs: { name: 'Not in the old backup' } });
		const fs = await import('node:fs');
		db.restoreDatabase(new Uint8Array(fs.readFileSync(file)));
		expect(names()).toEqual(['Old process']);
		// a backup from before the directory existed restores an empty directory
		expect(db.listDirectory()).toEqual([]);
		expect(db.getRun('r1')?.values).toEqual({ a: 'b' });
		// saving still works afterwards (the newer columns got their defaults)
		db.saveRun('r1', 'Old case', { a: 'c' }, 1);
		expect(db.getRun('r1')?.values).toEqual({ a: 'c' });
	});

	it('keeps only the five newest safety copies', () => {
		const backup = db.backupDatabase();
		for (let i = 0; i < 7; i++) db.restoreDatabase(backup);
		expect(
			readdirSync(join(DATA, 'backups')).filter((f) => f.startsWith('before-restore-'))
		).toHaveLength(5);
	});
});
