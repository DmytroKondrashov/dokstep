import type { Key } from './i18n/translate.ts';
import {
	ENTRY_ATTRS,
	type DirectoryEntry,
	type DirectoryLink,
	type EntryAttr,
	type EntryKind,
	type Field
} from './types.ts';

/* Directory helpers shared by the browser and the server. */

export const ENTRY_KINDS: EntryKind[] = ['person', 'org'];

export const isEntryKind = (k: unknown): k is EntryKind => k === 'person' || k === 'org';
export const isAttrOf = (kind: EntryKind, a: unknown): a is EntryAttr =>
	(ENTRY_ATTRS[kind] as readonly string[]).includes(a as string);

/** Only known attributes, trimmed, empty ones dropped (input is untrusted). */
export function cleanAttrs(kind: EntryKind, raw: unknown): DirectoryEntry['attrs'] {
	const out: DirectoryEntry['attrs'] = {};
	if (!raw || typeof raw !== 'object') return out;
	for (const a of ENTRY_ATTRS[kind]) {
		const v = (raw as Record<string, unknown>)[a];
		if (typeof v === 'string' && v.trim()) out[a] = v.trim().slice(0, 2000);
	}
	return out;
}

/** A field's directory link, or null if it is missing or broken. */
export function cleanLink(raw: unknown): DirectoryLink | null {
	if (!raw || typeof raw !== 'object') return null;
	const { kind, role, attr } = raw as Record<string, unknown>;
	if (!isEntryKind(kind) || !isAttrOf(kind, attr) || typeof role !== 'string' || !role.trim())
		return null;
	return { kind, role: role.trim().slice(0, 100), attr };
}

export interface Role {
	kind: EntryKind;
	role: string;
	fields: Field[];
}

/** Roles used by these fields (same kind and role = one role), in order of first use. */
export function rolesOf(fields: Field[]): Role[] {
	const roles: Role[] = [];
	for (const f of fields) {
		const l = f.directory;
		if (!l) continue;
		const r = roles.find((x) => x.kind === l.kind && x.role === l.role);
		if (r) r.fields.push(f);
		else roles.push({ kind: l.kind, role: l.role, fields: [f] });
	}
	return roles;
}

/** Values an entry gives to the role's fields (fields whose attribute the entry lacks are left). */
export function valuesFrom(entry: DirectoryEntry, fields: Field[]): Record<string, string> {
	const out: Record<string, string> = {};
	for (const f of fields) {
		const v = f.directory && entry.attrs[f.directory.attr];
		if (v) out[f.id] = v;
	}
	return out;
}

/** An entry built from the role's current values (the first value of each attribute wins). */
export function attrsFrom(
	fields: Field[],
	values: Record<string, string>
): DirectoryEntry['attrs'] {
	const out: DirectoryEntry['attrs'] = {};
	for (const f of fields) {
		const v = values[f.id]?.trim();
		if (f.directory && v && !out[f.directory.attr]) out[f.directory.attr] = v;
	}
	return out;
}

/** The entry whose details the current values match (so the picker shows it as chosen). */
export function matchingEntry(
	entries: DirectoryEntry[],
	role: Role,
	values: Record<string, string>
): DirectoryEntry | undefined {
	return entries.find(
		(e) =>
			e.kind === role.kind &&
			role.fields.some((f) => values[f.id]?.trim()) &&
			role.fields.every((f) => {
				const want = f.directory && e.attrs[f.directory.attr];
				return !want || values[f.id]?.trim() === want;
			})
	);
}

/** Interface label of an attribute (and of its example, with `.ex`). */
export const attrKey = (kind: EntryKind, attr: EntryAttr, example = false) =>
	`dir.${kind}.${attr}${example ? '.ex' : ''}` as Key;
