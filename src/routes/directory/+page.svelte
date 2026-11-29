<script lang="ts">
	import { untrack } from 'svelte';
	import { api } from '#lib/api.js';
	import AppHeader from '#lib/components/AppHeader.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { attrKey, ENTRY_KINDS } from '#lib/directory.js';
	import { useI18n } from '#lib/i18n/index.js';
	import { ENTRY_ATTRS, type DirectoryEntry, type EntryKind } from '#lib/types.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const { t } = useI18n();

	let entries = $state<DirectoryEntry[]>(untrack(() => data.entries));
	let kind = $state<EntryKind>('person');
	let query = $state('');
	/** The entry being edited; `id` is empty for a new one. */
	let editing = $state<{ id: string; kind: EntryKind; attrs: Record<string, string> } | null>(null);
	let saving = $state(false);
	let error = $state('');

	const shown = $derived(
		entries.filter(
			(e) =>
				e.kind === kind &&
				(!query.trim() ||
					Object.values(e.attrs).some((v) => v?.toLowerCase().includes(query.trim().toLowerCase())))
		)
	);
	const count = (k: EntryKind) => entries.filter((e) => e.kind === k).length;

	function edit(e?: DirectoryEntry) {
		error = '';
		editing = e
			? { id: e.id, kind: e.kind, attrs: { ...e.attrs } as Record<string, string> }
			: { id: '', kind, attrs: {} };
		requestAnimationFrame(() => document.getElementById('a-name')?.focus());
	}

	async function save(ev: SubmitEvent) {
		ev.preventDefault();
		if (!editing) return;
		saving = true;
		error = '';
		try {
			const saved = await api<DirectoryEntry>('/api/directory', 'POST', {
				id: editing.id || undefined,
				kind: editing.kind,
				attrs: editing.attrs
			});
			entries = [...entries.filter((e) => e.id !== saved.id), saved].sort((a, b) =>
				(a.attrs.name ?? '').localeCompare(b.attrs.name ?? '')
			);
			editing = null;
		} catch (e) {
			error = (e as Error).message;
		} finally {
			saving = false;
		}
	}

	async function remove(e: DirectoryEntry) {
		if (!confirm(t('home.confirmDelete', { what: e.attrs.name ?? '' }))) return;
		await api(`/api/directory?id=${encodeURIComponent(e.id)}`, 'DELETE');
		entries = entries.filter((x) => x.id !== e.id);
		if (editing?.id === e.id) editing = null;
	}
</script>

<svelte:head><title>{t('dir.title')} · Dokstep</title></svelte:head>

<AppHeader crumbs={[{ href: '/', label: t('nav.processes') }, { label: t('dir.title') }]} />

<main class="mx-auto w-full max-w-4xl flex-1 px-6 pt-8 pb-16">
	<div class="mb-6 flex flex-wrap items-end gap-4">
		<div class="min-w-64 flex-1">
			<h1 class="text-3xl font-bold tracking-tight">{t('dir.title')}</h1>
			<p class="mt-2 max-w-2xl text-[15px] text-muted">{t('dir.intro')}</p>
		</div>
		<button class="btn btn-primary" onclick={() => edit()}>
			<Icon name="plus" /> {kind === 'person' ? t('dir.addPerson') : t('dir.addOrg')}
		</button>
	</div>

	<div class="mb-4 flex flex-wrap items-center gap-3">
		<div class="segmented" role="tablist" aria-label={t('dir.title')}>
			{#each ENTRY_KINDS as k (k)}
				<button role="tab" class="flex items-center gap-1.5" aria-selected={kind === k} onclick={() => ((kind = k), (editing = null))}>
					<Icon name={k === 'person' ? 'user' : 'building'} />
					{k === 'person' ? t('dir.people') : t('dir.orgs')}
					<span class="text-faint">{count(k)}</span>
				</button>
			{/each}
		</div>
		<label class="relative min-w-56 flex-1">
			<span class="sr-only">{t('dir.search')}</span>
			<Icon name="search" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
			<input class="input pl-9" type="search" bind:value={query} placeholder={t('dir.search')} />
		</label>
	</div>

	{#if editing}
		<form class="card mb-4 grid gap-4 p-5" onsubmit={save}>
			<h2 class="section-title">
				{editing.id ? t('dir.editEntry') : editing.kind === 'person' ? t('dir.addPerson') : t('dir.addOrg')}
			</h2>
			<div class="grid gap-4 sm:grid-cols-2">
				{#each ENTRY_ATTRS[editing.kind] as a (a)}
					<div class={a === 'name' || a === 'address' ? 'sm:col-span-2' : ''}>
						<label class="label" for="a-{a}">
							{t(attrKey(editing.kind, a))}{#if a === 'name'}<span class="text-danger" aria-hidden="true">&nbsp;★</span>{/if}
						</label>
						<input
							id="a-{a}"
							class="input"
							bind:value={editing.attrs[a]}
							required={a === 'name'}
							placeholder={t(attrKey(editing.kind, a, true))}
						/>
					</div>
				{/each}
			</div>
			{#if editing.kind === 'person'}
				<p class="text-[13px] text-muted">{t('dir.nameHint')}</p>
			{/if}
			{#if error}
				<p class="flex items-center gap-2 text-sm text-danger" role="alert"><Icon name="alert" /> {error}</p>
			{/if}
			<div class="flex justify-end gap-2">
				<button type="button" class="btn" onclick={() => (editing = null)}>{t('common.cancel')}</button>
				<button class="btn btn-primary" disabled={saving}><Icon name="check" /> {t('dir.save')}</button>
			</div>
		</form>
	{/if}

	{#if shown.length}
		<ul class="grid gap-2">
			{#each shown as e (e.id)}
				<li class="card flex items-start gap-4 p-4">
					<span class="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sunken text-muted">
						<Icon name={e.kind === 'person' ? 'user' : 'building'} size={18} />
					</span>
					<div class="min-w-0 flex-1">
						<p class="font-semibold break-words">{e.attrs.name}</p>
						<dl class="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted">
							{#each ENTRY_ATTRS[e.kind].filter((a) => a !== 'name' && e.attrs[a]) as a (a)}
								<div class="flex gap-1.5"><dt>{t(attrKey(e.kind, a))}:</dt><dd class="text-ink">{e.attrs[a]}</dd></div>
							{/each}
						</dl>
					</div>
					<button class="btn btn-sm" onclick={() => edit(e)}><Icon name="pencil" /> {t('home.edit')}</button>
					<button class="btn btn-sm btn-icon" title={t('dir.delete', { name: e.attrs.name ?? '' })} onclick={() => remove(e)}>
						<Icon name="trash" /><span class="sr-only">{t('dir.delete', { name: e.attrs.name ?? '' })}</span>
					</button>
				</li>
			{/each}
		</ul>
	{:else if !editing}
		<div class="card p-8 text-center text-sm text-muted">
			<p>{query ? t('dir.nothingFound') : kind === 'person' ? t('dir.emptyPeople') : t('dir.emptyOrgs')}</p>
			{#if !query}<p class="mt-2">{t('dir.emptyHint')}</p>{/if}
		</div>
	{/if}
</main>
