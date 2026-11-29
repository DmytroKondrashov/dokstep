<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { api } from '#lib/api.js';
	import AppHeader from '#lib/components/AppHeader.svelte';
	import DocThumb from '#lib/components/DocThumb.svelte';
	import HowSteps from '#lib/components/HowSteps.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { useI18n } from '#lib/i18n/index.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const i18n = useI18n();
	const { t } = i18n;

	let creating = $state(false);
	let query = $state('');

	const q = $derived(query.trim().toLowerCase());
	const workflows = $derived(data.workflows.filter((w) => !q || w.name.toLowerCase().includes(q)));
	const runs = $derived(
		data.runs.filter((r) => !q || `${r.name} ${r.workflowName}`.toLowerCase().includes(q))
	);

	const fmt = (iso: string) =>
		new Date(iso).toLocaleString(i18n.locale, { dateStyle: 'short', timeStyle: 'short' });
	/* ---------- export / import ---------- */
	let exportDialog: HTMLDialogElement;
	let picked = $state<string[]>([]);
	let withRuns = $state(false);
	let importing = $state(false);
	let notice = $state<{ kind: 'ok' | 'error'; text: string } | null>(null);

	function openExport() {
		picked = data.workflows.map((w) => w.id);
		withRuns = false;
		exportDialog.showModal();
	}

	const exportUrl = (ids: string[], runs = false) =>
		`/api/export?ids=${ids.join(',')}${runs ? '&runs=1' : ''}`;

	function download(url: string) {
		const a = document.createElement('a');
		a.href = url;
		a.download = '';
		a.click();
	}

	async function importFile(file: File | undefined) {
		if (!file) return;
		importing = true;
		notice = null;
		try {
			const fd = new FormData();
			fd.append('file', file);
			const r = await api<{ workflows: { name: string }[]; runs: number; droppedMarks: number }>(
				'/api/import',
				'POST',
				fd
			);
			await invalidateAll();
			const names = r.workflows.map((w) => `«${w.name}»`).join(', ');
			notice = {
				kind: 'ok',
				text:
					t('home.imported', { names }) +
					(r.runs ? t('home.importedRuns', { n: r.runs }) : '') +
					(r.droppedMarks ? t('home.importedDropped', { n: r.droppedMarks }) : '')
			};
		} catch (e) {
			notice = { kind: 'error', text: t('home.importFailed', { error: (e as Error).message }) };
		} finally {
			importing = false;
		}
	}

	let restoring = $state(false);

	/* ---------- the «Data» menu ---------- */
	let menuOpen = $state(false);
	let menuBox: HTMLElement;
	let importInput: HTMLInputElement;
	let restoreInput: HTMLInputElement;
	function onWindowPointer(e: PointerEvent) {
		if (menuOpen && menuBox && !menuBox.contains(e.target as Node)) menuOpen = false;
	}
	function onWindowKey(e: KeyboardEvent) {
		if (e.key === 'Escape' && menuOpen) {
			menuOpen = false;
			menuBox?.querySelector<HTMLButtonElement>('button')?.focus();
		}
	}
	async function restoreFile(file: File | undefined) {
		if (!file || !confirm(t('home.restoreConfirm', { name: file.name }))) return;
		restoring = true;
		notice = null;
		try {
			const fd = new FormData();
			fd.append('file', file);
			const r = await api<{
				counts: { workflows: number; documents: number; runs: number };
				safetyCopy: string;
			}>('/api/restore', 'POST', fd);
			await invalidateAll();
			notice = {
				kind: 'ok',
				text: t('home.restored', {
					workflows: t('count.workflows', { n: r.counts.workflows }),
					documents: t('count.docs', { n: r.counts.documents }),
					runs: t('count.runs', { n: r.counts.runs }),
					copy: r.safetyCopy
				})
			};
		} catch (e) {
			notice = { kind: 'error', text: t('home.restoreFailed', { error: (e as Error).message }) };
		} finally {
			restoring = false;
		}
	}

	const confirmDelete = (what: string) => (e: SubmitEvent) => {
		if (!confirm(t('home.confirmDelete', { what }))) e.preventDefault();
	};
</script>

<svelte:window onpointerdown={onWindowPointer} onkeydown={onWindowKey} />

<AppHeader>
	{#snippet actions()}
		<label class="relative flex w-80 max-w-full items-center">
			<span class="sr-only">{t('home.search')}</span>
			<Icon name="search" size={18} class="absolute left-3 text-muted" />
			<input
				type="search"
				bind:value={query}
				placeholder={t('home.search')}
				class="input h-10 bg-sunken pl-10 text-sm"
			/>
		</label>
	{/snippet}
</AppHeader>

<main class="mx-auto max-w-7xl px-6 pt-10 pb-16">
	<div class="mb-7 flex flex-wrap items-end justify-between gap-6">
		<div class="max-w-2xl">
			<h1 class="mb-2 text-[34px] leading-tight font-bold tracking-tight">{t('home.title')}</h1>
			<p class="text-base text-muted">
				{t('home.intro')}
			</p>
		</div>
		<div class="flex flex-wrap gap-2.5">
			<div class="relative" bind:this={menuBox}>
				<button
					class="btn"
					aria-haspopup="true"
					aria-expanded={menuOpen}
					aria-controls="data-menu"
					disabled={importing || restoring}
					onclick={() => (menuOpen = !menuOpen)}
				>
					<Icon name="database" />
					{importing || restoring ? t('menu.busy') : t('menu.data')}
					<Icon name="down" size={14} class="transition-transform {menuOpen ? 'rotate-180' : ''}" />
				</button>
				{#if menuOpen}
					<div
						id="data-menu"
						class="card absolute left-0 z-40 mt-1.5 w-[22rem] max-w-[calc(100vw-2rem)] p-1.5 shadow-[0_12px_32px_rgb(22_27_38/0.16)]"
					>
						{#snippet item(
							icon: 'import' | 'export' | 'database' | 'history',
							tone: string,
							title: string,
							desc: string,
							run: () => void,
							disabled = false
						)}
							<button
								class="flex w-full cursor-pointer items-start gap-3 rounded-lg p-2.5 text-left hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-50"
								{disabled}
								onclick={() => {
									menuOpen = false;
									run();
								}}
							>
								<span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg {tone}">
									<Icon name={icon} size={18} />
								</span>
								<span class="min-w-0">
									<span class="block text-sm font-semibold">{title}</span>
									<span class="block text-[13px] leading-snug text-muted">{desc}</span>
								</span>
							</button>
						{/snippet}
						<p class="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">
							{t('menu.share')}
						</p>
						{@render item('import', 'bg-accent-soft text-accent', t('menu.importTitle'), t('menu.importDesc'), () =>
							importInput.click()
						)}
						{@render item(
							'export',
							'bg-accent-soft text-accent',
							t('menu.exportTitle'),
							t('menu.exportDesc'),
							openExport,
							!data.workflows.length
						)}
						<div class="mx-2.5 my-1.5 border-t border-line-soft"></div>
						<p class="px-2.5 pt-1 pb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">
							{t('menu.backupSection')}
						</p>
						{@render item('database', 'bg-inh-soft text-inh-ink', t('menu.backupTitle'), t('menu.backupDesc'), () =>
							download('/api/backup')
						)}
						{@render item('history', 'bg-danger-soft text-danger', t('menu.restoreTitle'), t('menu.restoreDesc'), () =>
							restoreInput.click()
						)}
					</div>
				{/if}
				<input
					bind:this={importInput}
					type="file"
					accept=".dokstep,.zip"
					class="sr-only"
					tabindex="-1"
					aria-hidden="true"
					onchange={(e) => {
						importFile(e.currentTarget.files?.[0]);
						e.currentTarget.value = '';
					}}
				/>
				<input
					bind:this={restoreInput}
					type="file"
					accept=".db,application/vnd.sqlite3"
					class="sr-only"
					tabindex="-1"
					aria-hidden="true"
					onchange={(e) => {
						restoreFile(e.currentTarget.files?.[0]);
						e.currentTarget.value = '';
					}}
				/>
			</div>
			<form method="POST" action="?/createDemo">
				<button class="btn">{t('home.openDemo')}</button>
			</form>
			<button class="btn btn-primary" onclick={() => (creating = true)}>
				<Icon name="plus" size={18} stroke={2.2} /> {t('home.newWorkflow')}
			</button>
		</div>
	</div>

	{#if notice}
		<p
			class="mb-6 flex items-start gap-2 rounded-xl px-4 py-3 text-sm {notice.kind === 'ok'
				? 'bg-inh-soft text-inh-ink'
				: 'bg-danger-soft text-danger'}"
			role={notice.kind === 'ok' ? 'status' : 'alert'}
		>
			<Icon name={notice.kind === 'ok' ? 'check' : 'alert'} size={18} class="mt-0.5" />
			<span class="flex-1">{notice.text}</span>
			<button class="font-semibold hover:underline" onclick={() => (notice = null)}>{t('common.close')}</button>
		</p>
	{/if}

	{#if creating}
		<form method="POST" action="?/createWorkflow" use:enhance class="card mb-6 flex flex-wrap items-end gap-3 p-5">
			<label class="min-w-64 flex-1">
				<span class="label">{t('home.workflowName')}</span>
				<!-- svelte-ignore a11y_autofocus -->
				<input name="name" class="input" placeholder={t('home.workflowNameExample')} autofocus />
			</label>
			<button class="btn btn-primary">{t('home.create')}</button>
			<button type="button" class="btn btn-ghost" onclick={() => (creating = false)}>{t('common.cancel')}</button>
			{#if form?.error}<p class="w-full text-sm text-danger">{form.error}</p>{/if}
		</form>
	{/if}

	{#if !data.workflows.length}
		<section class="card mb-10 grid gap-6 p-6 sm:p-8" aria-labelledby="welcome-title">
			<div class="max-w-2xl">
				<h2 id="welcome-title" class="mb-2 text-2xl font-bold tracking-tight">{t('guide.welcome')}</h2>
				<p class="text-[15px] text-muted">{t('guide.welcomeText')}</p>
			</div>
			<HowSteps />
			<div class="flex flex-wrap items-center gap-2.5">
				<form method="POST" action="?/createDemo">
					<button class="btn btn-primary"><Icon name="sparkle" /> {t('guide.tryDemo')}</button>
				</form>
				<button class="btn" onclick={() => (creating = true)}><Icon name="plus" /> {t('guide.ownProcess')}</button>
				<a href="/help" class="btn btn-ghost no-underline"><Icon name="help" /> {t('guide.readMore')}</a>
			</div>
		</section>
	{/if}

	<div class="mb-12 grid grid-cols-[repeat(auto-fill,minmax(360px,1fr))] gap-5">
		{#each workflows as wf (wf.id)}
			<article class="card flex flex-col gap-4 p-5">
				<div class="flex items-start gap-1.5 overflow-x-auto rounded-xl bg-sunken p-4">
					{#each wf.steps as s, i (i)}
						{#if i}
							<Icon name="arrow" size={18} class="mt-7 text-faint" />
						{/if}
						<div class="flex flex-col items-center gap-1.5">
							<DocThumb bars={s.bars} />
							<span class="max-w-20 truncate text-xs text-muted" title={s.name}>{s.name}</span>
						</div>
					{:else}
						<p class="text-sm text-muted">{t('home.noSteps')}</p>
					{/each}
				</div>
				<div>
					<h2 class="mb-1 text-[19px] font-semibold tracking-tight">
						<a href="/workflows/{wf.id}" class="text-ink no-underline hover:underline">{wf.name}</a>
					</h2>
					<p class="text-sm text-muted">
						{t('count.steps', { n: wf.steps.length })} · {t('count.docs', { n: wf.docs })}
						· {t('count.fields', { n: wf.fields })}
					</p>
				</div>
				<div class="mt-auto flex flex-wrap items-center gap-2 border-t border-line-soft pt-3.5">
					<span class="flex-1 text-[13px] text-muted">
						{wf.runs ? t('home.runsCount', { n: wf.runs }) : t('home.noRuns')}
					</span>
					<button
						class="btn btn-ghost btn-icon btn-sm"
						aria-label={t('home.exportOne', { name: wf.name })}
						title={t('home.exportToFile')}
						onclick={() => download(exportUrl([wf.id]))}
					>
						<Icon name="download" />
					</button>
					<form method="POST" action="?/deleteWorkflow" use:enhance onsubmit={confirmDelete(t('home.deleteWorkflowWhat', { name: wf.name }))}>
						<input type="hidden" name="id" value={wf.id} />
						<button class="btn btn-ghost btn-icon btn-sm" aria-label={t('home.deleteWorkflow', { name: wf.name })}>
							<Icon name="trash" />
						</button>
					</form>
					<a href="/workflows/{wf.id}" class="btn btn-sm h-10 no-underline">{t('home.edit')}</a>
					<form method="POST" action="?/createRun">
						<input type="hidden" name="workflowId" value={wf.id} />
						<button class="btn btn-primary btn-sm h-10" disabled={!wf.docs}>{t('home.generate')}</button>
					</form>
				</div>
			</article>
		{/each}

		<button
			class="flex min-h-72 cursor-pointer flex-col items-center justify-center gap-2.5 rounded-2xl border-[1.5px] border-dashed border-[#b8c0cc] p-6 text-muted hover:border-accent hover:bg-surface/60"
			onclick={() => (creating = true)}
		>
			<span class="flex h-12 w-12 items-center justify-center rounded-xl border border-line bg-surface text-ink">
				<Icon name="plus" size={22} />
			</span>
			<span class="text-base font-semibold text-ink">{t('home.newWorkflow')}</span>
			<span class="max-w-64 text-center text-sm">
				{t('home.newWorkflowHint')}
			</span>
		</button>
	</div>

	<section aria-labelledby="cases-title" id="cases">
		<h2 id="cases-title" class="mb-3.5 text-[22px] font-bold tracking-tight">{t('home.recentRuns')}</h2>
		{#if !runs.length}
			<p class="card p-6 text-sm text-muted">
				{t('home.runsEmpty')}
			</p>
		{:else}
			<div class="card overflow-x-auto">
				<table class="w-full min-w-[760px] border-collapse text-sm">
					<thead>
						<tr class="text-left text-[13px] text-muted">
							<th scope="col" class="border-b border-line-soft px-5 py-3.5 font-semibold">{t('home.colRun')}</th>
							<th scope="col" class="border-b border-line-soft px-5 py-3.5 font-semibold">{t('home.colWorkflow')}</th>
							<th scope="col" class="border-b border-line-soft px-5 py-3.5 font-semibold">{t('home.colProgress')}</th>
							<th scope="col" class="border-b border-line-soft px-5 py-3.5 font-semibold">{t('home.colChanged')}</th>
							<th scope="col" class="border-b border-line-soft px-5 py-3.5"><span class="sr-only">{t('home.colActions')}</span></th>
						</tr>
					</thead>
					<tbody>
						{#each runs as r (r.id)}
							{@const done = r.stepsDone >= r.stepsTotal}
							<tr class="border-b border-line-soft last:border-0">
								<td class="px-5 py-4">
									<a href="/runs/{r.id}" class="font-semibold text-ink no-underline hover:underline">{r.name}</a>
								</td>
								<td class="px-5 py-4 text-muted">{r.workflowName}</td>
								<td class="px-5 py-4">
									<div class="flex items-center gap-2.5">
										<div class="flex gap-1" aria-hidden="true">
											{#each { length: r.stepsTotal }, i (i)}
												<span
													class="h-1.5 w-[22px] rounded-full {i < r.stepsDone ? 'bg-inh-line' : i === r.stepsDone ? 'bg-accent' : 'bg-line'}"
												></span>
											{/each}
										</div>
										{#if done}
											<span class="font-semibold text-inh-ink">{t('home.runDone')}</span>
										{:else}
											<span class="text-muted">{t('home.runStep', { n: r.stepsDone + 1, total: r.stepsTotal })}</span>
										{/if}
									</div>
								</td>
								<td class="px-5 py-4 text-muted">{fmt(r.updatedAt)}</td>
								<td class="px-5 py-4">
									<div class="flex items-center justify-end gap-3">
										<a href="/runs/{r.id}" class="font-semibold text-accent">{t(done ? 'home.open' : 'home.continue')}</a>
										<form method="POST" action="?/duplicateRun">
											<input type="hidden" name="id" value={r.id} />
											<button
												class="btn btn-ghost btn-icon btn-sm"
												aria-label={t('home.duplicateRun', { name: r.name })}
												title={t('run.duplicateHint')}
											>
												<Icon name="plus" />
											</button>
										</form>
										<form method="POST" action="?/deleteRun" use:enhance onsubmit={confirmDelete(t('home.deleteRunWhat', { name: r.name }))}>
											<input type="hidden" name="id" value={r.id} />
											<button class="btn btn-ghost btn-icon btn-sm" aria-label={t('home.deleteRun', { name: r.name })}>
												<Icon name="trash" />
											</button>
										</form>
									</div>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</section>
</main>

<dialog
	bind:this={exportDialog}
	aria-labelledby="export-title"
	class="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-ink shadow-[0_16px_48px_rgb(22_27_38/0.24)] backdrop:bg-ink/40"
>
	<form
		method="dialog"
		class="flex max-h-[80vh] flex-col"
		onsubmit={() => download(exportUrl(picked, withRuns))}
	>
		<div class="border-b border-line-soft p-5">
			<h2 id="export-title" class="text-lg font-bold">{t('export.title')}</h2>
			<p class="mt-1 text-sm text-muted">
				{t('export.intro')}
			</p>
		</div>
		<fieldset class="min-h-0 flex-1 overflow-y-auto px-5 py-3">
			<legend class="sr-only">{t('export.legend')}</legend>
			<div class="mb-2 flex gap-3 text-[13px]">
				<button type="button" class="font-semibold text-accent hover:underline" onclick={() => (picked = data.workflows.map((w) => w.id))}>
					{t('export.all')}
				</button>
				<button type="button" class="font-semibold text-accent hover:underline" onclick={() => (picked = [])}>
					{t('export.none')}
				</button>
			</div>
			{#each data.workflows as wf (wf.id)}
				<label class="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-sunken">
					<input type="checkbox" value={wf.id} bind:group={picked} class="h-4 w-4" />
					<span class="min-w-0 flex-1 truncate font-medium">{wf.name}</span>
					<span class="text-[13px] text-muted">{t('count.docs', { n: wf.docs })}</span>
				</label>
			{/each}
		</fieldset>
		<div class="border-t border-line-soft p-5">
			<label class="mb-1 flex items-center gap-3 text-sm font-medium">
				<input type="checkbox" bind:checked={withRuns} class="h-4 w-4" />
				{t('export.withRuns')}
			</label>
			<p class="mb-4 pl-7 text-[13px] {withRuns ? 'text-own-ink' : 'text-muted'}">
				{withRuns
					? t('export.withRunsWarn')
					: t('export.withoutRuns')}
			</p>
			<div class="flex justify-end gap-2">
				<button type="button" class="btn" onclick={() => exportDialog.close()}>{t('common.cancel')}</button>
				<button class="btn btn-primary" disabled={!picked.length}>
					<Icon name="download" /> {picked.length ? t('export.downloadN', { n: picked.length }) : t('export.download')}
				</button>
			</div>
		</div>
	</form>
</dialog>
