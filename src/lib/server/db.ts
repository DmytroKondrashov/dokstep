import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
	DirectoryEntry,
	DocPreview,
	EntryKind,
	Mark,
	Run,
	Workflow,
	WorkflowDefinition,
	WorkflowSummary
} from '#lib/types.js';
import { UserError } from './errors.ts';

/**
 * SQLite storage (built into Node ≥ 22). One file: `$DATA_DIR/dokstep.db` (default `./data`).
 * Workflow definitions are JSON; uploaded example documents are BLOBs with their preview.
 */
const DATA_DIR = process.env.DATA_DIR || 'data';
mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(join(DATA_DIR, 'dokstep.db'));
db.exec(`
	-- another process holding the file (a second server, a backup, the sqlite3 tool) makes
	-- writes wait up to 5 s instead of failing at once
	PRAGMA busy_timeout = 5000;
	PRAGMA journal_mode = WAL;
	-- every committed save is on disk before the request returns (survives a crash / power loss)
	PRAGMA synchronous = FULL;
	PRAGMA foreign_keys = ON;
	CREATE TABLE IF NOT EXISTS workflows (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		description TEXT NOT NULL DEFAULT '',
		definition TEXT NOT NULL,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);
	CREATE TABLE IF NOT EXISTS documents (
		id TEXT PRIMARY KEY,
		workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
		name TEXT NOT NULL,
		data BLOB NOT NULL,
		preview TEXT NOT NULL,
		created_at TEXT NOT NULL
	);
	CREATE INDEX IF NOT EXISTS documents_workflow ON documents(workflow_id);
	CREATE TABLE IF NOT EXISTS runs (
		id TEXT PRIMARY KEY,
		workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
		name TEXT NOT NULL,
		"values" TEXT NOT NULL,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);
	CREATE INDEX IF NOT EXISTS runs_workflow ON runs(workflow_id);
	CREATE TABLE IF NOT EXISTS directory (
		id TEXT PRIMARY KEY,
		kind TEXT NOT NULL,
		attrs TEXT NOT NULL,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);
`);

/** Add columns; another process starting at the same moment may have added them already. */
function addColumns(...statements: string[]) {
	for (const sql of statements) {
		try {
			db.exec(sql);
		} catch (e) {
			if (!/duplicate column/i.test((e as Error).message)) throw e;
		}
	}
}

// Migration: `rev` = client revision of the last applied save (see saveWorkflow / saveRun).
for (const table of ['workflows', 'runs']) {
	const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
	if (!cols.some((c) => c.name === 'rev'))
		addColumns(`ALTER TABLE ${table} ADD COLUMN rev INTEGER NOT NULL DEFAULT 0`);
}

// Migration: one level of undo for in-app text edits of an example document.
{
	const cols = db.prepare('PRAGMA table_info(documents)').all() as { name: string }[];
	if (!cols.some((c) => c.name === 'prev_data'))
		addColumns(
			'ALTER TABLE documents ADD COLUMN prev_data BLOB',
			'ALTER TABLE documents ADD COLUMN prev_preview TEXT',
			'ALTER TABLE documents ADD COLUMN prev_marks TEXT'
		);
}

/** Run `fn` in one transaction: all of it is stored, or none. */
export function transaction<T>(fn: () => T): T {
	db.exec('BEGIN IMMEDIATE');
	try {
		const out = fn();
		db.exec('COMMIT');
		return out;
	} catch (e) {
		db.exec('ROLLBACK');
		throw e;
	}
}

const now = () => new Date().toISOString();
export const newId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 16);

type Row = Record<string, unknown>;

function toWorkflow(r: Row): Workflow {
	return {
		id: r.id as string,
		name: r.name as string,
		description: r.description as string,
		...(JSON.parse(r.definition as string) as WorkflowDefinition),
		createdAt: r.created_at as string,
		updatedAt: r.updated_at as string
	};
}

function toRun(r: Row): Run {
	return {
		id: r.id as string,
		workflowId: r.workflow_id as string,
		name: r.name as string,
		values: JSON.parse(r.values as string),
		createdAt: r.created_at as string,
		updatedAt: r.updated_at as string
	};
}

/* ---------- workflows ---------- */

export function listWorkflows(): WorkflowSummary[] {
	const rows = db.prepare('SELECT * FROM workflows ORDER BY updated_at DESC').all() as Row[];
	return rows.map((r) => {
		const w = toWorkflow(r);
		return {
			id: w.id,
			name: w.name,
			description: w.description,
			steps: w.steps.length,
			docs: w.steps.reduce((n, s) => n + s.docs.length, 0),
			updatedAt: w.updatedAt
		};
	});
}

export function getWorkflow(id: string): Workflow | null {
	const r = db.prepare('SELECT * FROM workflows WHERE id = ?').get(id) as Row | undefined;
	return r ? toWorkflow(r) : null;
}

export function createWorkflow(name: string, description = '', def?: WorkflowDefinition): Workflow {
	const id = newId();
	const t = now();
	const definition: WorkflowDefinition = def ?? {
		steps: [{ id: newId(), name: 'Крок 1', docs: [], fields: [], marks: [] }]
	};
	db.prepare(
		'INSERT INTO workflows (id, name, description, definition, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
	).run(id, name, description, JSON.stringify(definition), t, t);
	return getWorkflow(id)!;
}

/**
 * Save name/description/steps and drop documents no step refers to any more.
 * `rev` is the client's revision of this snapshot: a save older than the last applied one
 * (a request that arrived late) is ignored. Returns the stored `updatedAt`.
 */
export function saveWorkflow(
	id: string,
	w: Pick<Workflow, 'name' | 'description' | 'steps'>,
	rev: number
): string {
	const definition: WorkflowDefinition = { steps: w.steps };
	const t = now();
	const res = db
		.prepare(
			'UPDATE workflows SET name = ?, description = ?, definition = ?, updated_at = ?, rev = ? WHERE id = ? AND rev <= ?'
		)
		.run(w.name, w.description ?? '', JSON.stringify(definition), t, rev, id, rev);
	if (!res.changes) return currentUpdatedAt('workflows', id);
	// Uploads land before the definition that refers to them is saved (and a draft may be
	// restored from the browser later), so only long-orphaned documents are removed.
	const used = new Set(w.steps.flatMap((s) => s.docs.map((d) => d.id)));
	const cutoff = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
	const docs = db
		.prepare('SELECT id FROM documents WHERE workflow_id = ? AND created_at < ?')
		.all(id, cutoff) as Row[];
	const del = db.prepare('DELETE FROM documents WHERE id = ?');
	for (const d of docs) if (!used.has(d.id as string)) del.run(d.id as string);
	return t;
}

function currentUpdatedAt(table: 'workflows' | 'runs', id: string): string {
	const r = db.prepare(`SELECT updated_at FROM ${table} WHERE id = ?`).get(id) as Row | undefined;
	return (r?.updated_at as string) ?? now();
}

export function deleteWorkflow(id: string) {
	db.prepare('DELETE FROM workflows WHERE id = ?').run(id);
}

/* ---------- documents ---------- */

export function addDocument(
	workflowId: string,
	name: string,
	data: Uint8Array,
	preview: DocPreview,
	id: string = newId()
) {
	db.prepare(
		'INSERT INTO documents (id, workflow_id, name, data, preview, created_at) VALUES (?, ?, ?, ?, ?, ?)'
	).run(id, workflowId, name, data, JSON.stringify(preview), now());
	return id;
}

export function getDocumentData(id: string): { name: string; data: Uint8Array } | null {
	const r = db.prepare('SELECT name, data FROM documents WHERE id = ?').get(id) as Row | undefined;
	return r ? { name: r.name as string, data: r.data as Uint8Array } : null;
}

export function getDocument(id: string) {
	const r = db
		.prepare(
			'SELECT workflow_id, name, data, preview, prev_data IS NOT NULL AS can_undo FROM documents WHERE id = ?'
		)
		.get(id) as Row | undefined;
	if (!r) return null;
	return {
		workflowId: r.workflow_id as string,
		name: r.name as string,
		data: r.data as Uint8Array,
		preview: JSON.parse(r.preview as string) as DocPreview,
		canUndo: !!r.can_undo
	};
}

/** Ids of a workflow's documents that have an edit to undo. */
export function undoableDocuments(workflowId: string): string[] {
	const rows = db
		.prepare('SELECT id FROM documents WHERE workflow_id = ? AND prev_data IS NOT NULL')
		.all(workflowId) as Row[];
	return rows.map((r) => r.id as string);
}

/** Replace one step's marks on document `docId` inside a stored definition. */
function setDocMarks(wf: Workflow, docId: string, marks: Mark[]) {
	for (const s of wf.steps)
		if (s.docs.some((d) => d.id === docId))
			s.marks = [...s.marks.filter((m) => m.docId !== docId), ...marks];
	db.prepare('UPDATE workflows SET definition = ?, updated_at = ? WHERE id = ?').run(
		JSON.stringify({ steps: wf.steps } satisfies WorkflowDefinition),
		now(),
		wf.id
	);
}

const docMarks = (wf: Workflow, docId: string) =>
	wf.steps.flatMap((s) => s.marks).filter((m) => m.docId === docId);

/**
 * Store an edited document and its moved marks together, keeping the previous version
 * (document + its marks) for undo.
 */
export function saveDocumentEdit(
	wf: Workflow,
	docId: string,
	data: Uint8Array,
	preview: DocPreview,
	marks: Mark[],
	/** New file name, when the file was replaced. */
	name?: string
) {
	transaction(() => {
		if (name) db.prepare('UPDATE documents SET name = ? WHERE id = ?').run(name, docId);
		const before = getDocument(docId)!;
		db.prepare(
			'UPDATE documents SET prev_data = ?, prev_preview = ?, prev_marks = ?, data = ?, preview = ? WHERE id = ?'
		).run(
			before.data,
			JSON.stringify(before.preview),
			JSON.stringify(docMarks(wf, docId)),
			data,
			JSON.stringify(preview),
			docId
		);
		setDocMarks(wf, docId, marks);
	});
}

/** Restore the version before the last edit (document and its marks). Returns them, or null. */
export function undoDocumentEdit(
	wf: Workflow,
	docId: string
): { preview: DocPreview; marks: Mark[] } | null {
	return transaction(() => {
		const r = db
			.prepare('SELECT prev_data, prev_preview, prev_marks FROM documents WHERE id = ?')
			.get(docId) as Row | undefined;
		if (!r?.prev_data) return null;
		db.prepare(
			'UPDATE documents SET data = prev_data, preview = prev_preview, prev_data = NULL, prev_preview = NULL, prev_marks = NULL WHERE id = ?'
		).run(docId);
		const marks = JSON.parse(r.prev_marks as string) as Mark[];
		setDocMarks(wf, docId, marks);
		return { preview: JSON.parse(r.prev_preview as string) as DocPreview, marks };
	});
}

export function getPreviews(workflowId: string): Record<string, DocPreview> {
	const rows = db
		.prepare('SELECT id, preview FROM documents WHERE workflow_id = ?')
		.all(workflowId) as Row[];
	return Object.fromEntries(rows.map((r) => [r.id as string, JSON.parse(r.preview as string)]));
}

/* ---------- runs ---------- */

export function listRuns(workflowId?: string): (Run & { workflowName: string })[] {
	const rows = (
		workflowId
			? db
					.prepare(
						'SELECT r.*, w.name AS workflow_name FROM runs r JOIN workflows w ON w.id = r.workflow_id WHERE r.workflow_id = ? ORDER BY r.updated_at DESC'
					)
					.all(workflowId)
			: db
					.prepare(
						'SELECT r.*, w.name AS workflow_name FROM runs r JOIN workflows w ON w.id = r.workflow_id ORDER BY r.updated_at DESC'
					)
					.all()
	) as Row[];
	return rows.map((r) => ({ ...toRun(r), workflowName: r.workflow_name as string }));
}

export function getRun(id: string): Run | null {
	const r = db.prepare('SELECT * FROM runs WHERE id = ?').get(id) as Row | undefined;
	return r ? toRun(r) : null;
}

export function createRun(
	workflowId: string,
	name: string,
	values: Record<string, string> = {}
): Run {
	const id = newId();
	const t = now();
	db.prepare(
		'INSERT INTO runs (id, workflow_id, name, "values", created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
	).run(id, workflowId, name, JSON.stringify(values), t, t);
	return getRun(id)!;
}

/** Values of a process's cases, newest first (for numbering). */
export function runValuesNewestFirst(workflowId: string): Record<string, string>[] {
	const rows = db
		.prepare('SELECT "values" FROM runs WHERE workflow_id = ? ORDER BY created_at DESC')
		.all(workflowId) as Row[];
	return rows.map((r) => JSON.parse(r.values as string));
}

/** Save a run's name and values; same `rev` rule as saveWorkflow. Returns `updatedAt`. */
export function saveRun(
	id: string,
	name: string,
	values: Record<string, string>,
	rev: number
): string {
	const t = now();
	const res = db
		.prepare(
			'UPDATE runs SET name = ?, "values" = ?, updated_at = ?, rev = ? WHERE id = ? AND rev <= ?'
		)
		.run(name, JSON.stringify(values), t, rev, id, rev);
	return res.changes ? t : currentUpdatedAt('runs', id);
}

export function deleteRun(id: string) {
	db.prepare('DELETE FROM runs WHERE id = ?').run(id);
}

/* ---------- backup ---------- */

/**
 * A complete, consistent copy of the database (processes, samples, cases): SQLite's
 * `VACUUM INTO` writes a compact snapshot even while others are saving. Restoring = putting
 * the file back as `$DATA_DIR/dokstep.db` while the server is stopped.
 */
export function backupDatabase(): Uint8Array {
	const dir = mkdtempSync(join(tmpdir(), 'dokstep-backup-'));
	const file = join(dir, 'dokstep.db');
	try {
		db.prepare('VACUUM INTO ?').run(file);
		return new Uint8Array(readFileSync(file));
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/* ---------- restore ---------- */

/** Columns a backup must have; newer columns (rev, undo) are optional, so old backups work. */
const REQUIRED: Record<'workflows' | 'documents' | 'runs', string[]> = {
	workflows: ['id', 'name', 'definition', 'created_at', 'updated_at'],
	documents: ['id', 'workflow_id', 'name', 'data', 'preview', 'created_at'],
	runs: ['id', 'workflow_id', 'name', 'values', 'created_at', 'updated_at']
};
const TABLES = ['workflows', 'documents', 'runs'] as const;
/** Tables newer versions added; a backup without them restores them as empty. */
const OPTIONAL_TABLES = ['directory'] as const;
/** Safety copies made before a restore, kept in `$DATA_DIR/backups`. */
const KEEP_SAFETY_COPIES = 5;

const columnsOf = (conn: DatabaseSync, table: string, schema = 'main') =>
	(conn.prepare(`PRAGMA ${schema}.table_info(${table})`).all() as { name: string }[]).map(
		(c) => c.name
	);

const parses = (v: unknown, check: (x: unknown) => boolean) => {
	try {
		return check(JSON.parse(String(v)));
	} catch {
		return false;
	}
};

/** Every check a backup must pass before it may replace anything; returns its row counts. */
function checkBackup(file: string): Record<(typeof TABLES)[number], number> {
	let src: DatabaseSync;
	try {
		src = new DatabaseSync(file, { readOnly: true });
	} catch {
		throw new UserError('err.notBackup');
	}
	try {
		const ok = (src.prepare('PRAGMA integrity_check').get() as Row | undefined)?.integrity_check;
		if (ok !== 'ok') throw new UserError('err.backupDamaged');
		for (const t of TABLES) {
			const cols = columnsOf(src, t);
			if (!REQUIRED[t].every((c) => cols.includes(c))) throw new UserError('err.notBackup');
		}
		const isObj = (x: unknown) => !!x && typeof x === 'object';
		for (const r of src.prepare('SELECT definition FROM workflows').all() as Row[])
			if (!parses(r.definition, (x) => isObj(x) && Array.isArray((x as WorkflowDefinition).steps)))
				throw new UserError('err.backupDamaged');
		for (const r of src.prepare('SELECT preview FROM documents').all() as Row[])
			if (!parses(r.preview, (x) => isObj(x) && isObj((x as DocPreview).text)))
				throw new UserError('err.backupDamaged');
		for (const r of src.prepare('SELECT "values" FROM runs').all() as Row[])
			if (!parses(r.values, isObj)) throw new UserError('err.backupDamaged');
		return Object.fromEntries(
			TABLES.map((t) => [
				t,
				(src.prepare(`SELECT count(*) AS n FROM ${t}`).get() as Row).n as number
			])
		) as Record<(typeof TABLES)[number], number>;
	} finally {
		src.close();
	}
}

/** Copy the current data to `$DATA_DIR/backups/before-restore-<time>.db`; keep the newest few. */
function safetyCopy(): string {
	const dir = join(DATA_DIR, 'backups');
	mkdirSync(dir, { recursive: true });
	const name = `before-restore-${now().replace(/[:.]/g, '-')}.db`;
	db.prepare('VACUUM INTO ?').run(join(dir, name));
	const old = readdirSync(dir)
		.filter((f) => f.startsWith('before-restore-') && f.endsWith('.db'))
		.sort()
		.reverse()
		.slice(KEEP_SAFETY_COPIES);
	for (const f of old) rmSync(join(dir, f), { force: true });
	return join('backups', name);
}

/**
 * Replace all data with a backup made by `backupDatabase` (any Dokstep version). The file is
 * checked first; the current data is saved as a safety copy; the replacement is one
 * transaction. Restored rows are stamped as changed now, so drafts that browsers still keep
 * from before the restore are recognised as stale and dropped instead of overwriting it.
 */
export function restoreDatabase(data: Uint8Array): {
	counts: Record<(typeof TABLES)[number], number>;
	safetyCopy: string;
} {
	const header = new TextDecoder().decode(data.subarray(0, 15));
	if (header !== 'SQLite format 3') throw new UserError('err.notBackup');

	const dir = mkdtempSync(join(tmpdir(), 'dokstep-restore-'));
	const file = join(dir, 'restore.db');
	try {
		writeFileSync(file, data);
		const counts = checkBackup(file);
		const safety = safetyCopy();

		db.prepare('ATTACH DATABASE ? AS src').run(file);
		try {
			transaction(() => {
				const t = now();
				for (const table of OPTIONAL_TABLES) {
					db.exec(`DELETE FROM main.${table}`);
					const src = columnsOf(db, table, 'src');
					if (!src.length) continue;
					const cols = columnsOf(db, table)
						.filter((c) => src.includes(c))
						.map((c) => `"${c}"`)
						.join(', ');
					db.exec(`INSERT INTO main.${table} (${cols}) SELECT ${cols} FROM src.${table}`);
				}
				for (const table of [...TABLES].reverse()) db.exec(`DELETE FROM main.${table}`);
				for (const table of TABLES) {
					const src = columnsOf(db, table, 'src');
					const cols = columnsOf(db, table)
						.filter((c) => src.includes(c))
						.map((c) => `"${c}"`)
						.join(', ');
					db.exec(`INSERT INTO main.${table} (${cols}) SELECT ${cols} FROM src.${table}`);
				}
				db.prepare('UPDATE workflows SET updated_at = ?').run(t);
				db.prepare('UPDATE runs SET updated_at = ?').run(t);
			});
		} finally {
			db.exec('DETACH DATABASE src');
		}
		return { counts, safetyCopy: safety };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/* ---------- directory ---------- */

function toEntry(r: Row): DirectoryEntry {
	return {
		id: r.id as string,
		kind: r.kind as EntryKind,
		attrs: JSON.parse(r.attrs as string),
		updatedAt: r.updated_at as string
	};
}

const entryName = (e: DirectoryEntry) => (e.attrs.name ?? '').trim();

export function listDirectory(): DirectoryEntry[] {
	const rows = db.prepare('SELECT * FROM directory').all() as Row[];
	return rows.map(toEntry).sort((a, b) => entryName(a).localeCompare(entryName(b)));
}

export function getEntry(id: string): DirectoryEntry | null {
	const r = db.prepare('SELECT * FROM directory WHERE id = ?').get(id) as Row | undefined;
	return r ? toEntry(r) : null;
}

/**
 * Create or update an entry. Without an id, an entry of the same kind and name is updated
 * (its other details merged), so «Save to directory» twice does not make duplicates.
 */
export function saveEntry(e: {
	id?: string;
	kind: EntryKind;
	attrs: DirectoryEntry['attrs'];
}): DirectoryEntry {
	const t = now();
	const name = (e.attrs.name ?? '').trim().toLowerCase();
	const existing =
		(e.id && getEntry(e.id)) ||
		(!e.id && name
			? listDirectory().find((x) => x.kind === e.kind && entryName(x).toLowerCase() === name)
			: null);
	if (existing) {
		const attrs = e.id ? e.attrs : { ...existing.attrs, ...e.attrs };
		db.prepare('UPDATE directory SET kind = ?, attrs = ?, updated_at = ? WHERE id = ?').run(
			e.kind,
			JSON.stringify(attrs),
			t,
			existing.id
		);
		return getEntry(existing.id)!;
	}
	const id = newId();
	db.prepare(
		'INSERT INTO directory (id, kind, attrs, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
	).run(id, e.kind, JSON.stringify(e.attrs), t, t);
	return getEntry(id)!;
}

export function deleteEntry(id: string) {
	db.prepare('DELETE FROM directory WHERE id = ?').run(id);
}
