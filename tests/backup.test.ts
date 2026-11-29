import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import {
	backupDatabase,
	createRun,
	getDocumentData,
	getWorkflow,
	saveRun
} from '../src/lib/server/db.ts';
import { createDemoWorkflow } from '../src/lib/server/demo.ts';

describe('backup', () => {
	it('is a complete, intact copy of all processes, samples and cases', async () => {
		const id = await createDemoWorkflow('en');
		const run = createRun(id, 'Backup check');
		saveRun(run.id, run.name, { x: 'value' }, 1);

		const data = backupDatabase();
		const dir = mkdtempSync(join(tmpdir(), 'dokstep-restore-'));
		try {
			const file = join(dir, 'dokstep.db');
			writeFileSync(file, data);
			const copy = new DatabaseSync(file);
			expect(copy.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });

			const wf = copy.prepare('SELECT name, definition FROM workflows WHERE id = ?').get(id) as {
				name: string;
				definition: string;
			};
			expect(wf.name).toBe(getWorkflow(id)!.name);
			expect(JSON.parse(wf.definition).steps).toEqual(getWorkflow(id)!.steps);

			for (const d of getWorkflow(id)!.steps.flatMap((s) => s.docs)) {
				const row = copy.prepare('SELECT data FROM documents WHERE id = ?').get(d.id) as {
					data: Uint8Array;
				};
				expect(new Uint8Array(row.data)).toEqual(new Uint8Array(getDocumentData(d.id)!.data));
			}
			const r = copy.prepare('SELECT "values" FROM runs WHERE id = ?').get(run.id) as {
				values: string;
			};
			expect(JSON.parse(r.values)).toEqual({ x: 'value' });
			copy.close();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
