<script lang="ts">
	import { beforeNavigate } from '$app/navigation';
	import { untrack } from 'svelte';
	import { api } from '#lib/api.js';
	import { Autosave, guardPage } from '#lib/autosave.svelte.js';
	import AppHeader from '#lib/components/AppHeader.svelte';
	import DocPreview from '#lib/components/DocPreview.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import SaveStatus from '#lib/components/SaveStatus.svelte';
	import { attrsFrom, matchingEntry, rolesOf, valuesFrom, type Role } from '#lib/directory.js';
	import { inheritedFields } from '#lib/editor.js';
	import { fillPreview } from '#lib/fillPreview.js';
	import { useI18n } from '#lib/i18n/index.js';
	import { parseAmount } from '#lib/numwords.js';
	import { dateStyleOf, describeTransform, formatDate, parseDate } from '#lib/transform.js';
	import type { DirectoryEntry, Field } from '#lib/types.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const { t } = useI18n();

	const wf = untrack(() => data.workflow);
	const previews = untrack(() => data.previews);
	const runId = untrack(() => data.run.id);
	type RunData = { name: string; values: Record<string, string> };
	type Saved = {
		updatedAt: string;
		resolved: Record<string, string>;
		markValues: Record<string, string>;
	};

	// Typed values are kept in the browser at once and saved in the background (see Autosave).
	const save = new Autosave<RunData>({
		key: `dokstep:run:${runId}`,
		base: untrack(() => data.run.updatedAt),
		delay: 350,
		send: async (d, o) => {
			const r = await api<Saved>(
				`/api/runs/${runId}`,
				'PUT',
				{ ...d, rev: o.rev },
				{ keepalive: o.keepalive }
			);
			resolved = r.resolved;
			markValues = r.markValues;
			return r.updatedAt;
		}
	});
	/** Values typed in this browser that never reached the server come back. */
	const draft = save.restore();
	let name = $state(untrack(() => draft?.name ?? data.run.name));
	const values = $state<Record<string, string>>(
		untrack(() => ({ ...(draft?.values ?? data.run.values) }))
	);
	let resolved = $state<Record<string, string>>(untrack(() => data.resolved));
	let markValues = $state<Record<string, string>>(untrack(() => data.markValues));
	let stepIndex = $state(0);
	let docId = $state<string | null>(null);
	let focusedField = $state<string | null>(null);
	const step = $derived(wf.steps[stepIndex]);
	const doc = $derived(step?.docs.find((d) => d.id === docId) ?? step?.docs[0]);

	/* ---------- autosave + resolve ---------- */
	let loaded = false;
	$effect(() => {
		const snap = { name, values: $state.snapshot(values) };
		// the first run only subscribes — unless a restored draft still has to reach the server
		if (!loaded) {
			loaded = true;
			if (!draft) return;
		}
		save.change(snap);
	});
	guardPage(save);
	beforeNavigate(() => {
		save.flush();
	});

	/* ---------- view data ---------- */
	const labels = new Map(wf.steps.flatMap((s) => s.fields).map((f) => [f.id, f.label]));
	const isAuto = (f: Field) => !values[f.id]?.trim() && !!f.defaultFrom;
	const isEmpty = (f: Field) => !resolved[f.id]?.trim();
	const emptyIn = (i: number) => wf.steps[i].fields.filter(isEmpty).length;
	const stepState = (i: number) => (i === stepIndex ? 'current' : emptyIn(i) ? 'todo' : 'done');
	const inherited = $derived(inheritedFields(wf.steps, stepIndex));
	const totalDocs = wf.steps.reduce((n, s) => n + s.docs.length, 0);

	const filled = $derived.by(() => {
		if (!doc || !previews[doc.id]) return null;
		const marks = step.marks.filter((m) => m.docId === doc.id);
		return fillPreview(
			previews[doc.id],
			marks.map((m) => ({
				id: m.id,
				para: m.para,
				start: m.start,
				end: m.end,
				value: markValues[m.id] ?? '',
				label: labels.get(m.fieldId) ?? '?'
			}))
		);
	});
	const active = $derived(
		new Set(
			focusedField ? step.marks.filter((m) => m.fieldId === focusedField).map((m) => m.id) : []
		)
	);

	function autoHint(f: Field) {
		if (!f.defaultFrom) return '';
		const d = describeTransform(t, f.defaultFrom.transform);
		return `${labels.get(f.defaultFrom.fieldId) ?? '?'}${d ? ` · ${d}` : ''}`;
	}

	/* ---------- directory ---------- */
	let directory = $state<DirectoryEntry[]>(untrack(() => data.directory));
	const allRoles = rolesOf(wf.steps.flatMap((s) => s.fields));
	const stepRoles = $derived(
		rolesOf(step?.fields ?? []).map(
			(r) => allRoles.find((a) => a.kind === r.kind && a.role === r.role)!
		)
	);
	let dirNotice = $state<{ role: string; text: string; error?: boolean } | null>(null);

	/** Fill every field of the role, in all steps, from the picked entry. */
	function pick(role: Role, id: string) {
		const entry = directory.find((e) => e.id === id);
		if (!entry) return;
		Object.assign(values, valuesFrom(entry, role.fields));
		dirNotice = null;
	}

	async function saveToDirectory(role: Role) {
		const attrs = attrsFrom(role.fields, resolved);
		Object.assign(attrs, attrsFrom(role.fields, values));
		if (!attrs.name) {
			dirNotice = { role: role.role, text: t('run.dirNeedsName'), error: true };
			return;
		}
		try {
			const saved = await api<DirectoryEntry>('/api/directory', 'POST', { kind: role.kind, attrs });
			directory = [...directory.filter((e) => e.id !== saved.id), saved].sort((a, b) =>
				(a.attrs.name ?? '').localeCompare(b.attrs.name ?? '')
			);
			dirNotice = { role: role.role, text: t('run.savedToDirectory') };
		} catch (e) {
			dirNotice = { role: role.role, text: (e as Error).message, error: true };
		}
	}

	let duplicateForm: HTMLFormElement;
	/** The copy is made from what the server has: save first. */
	async function duplicate() {
		await save.flush();
		duplicateForm.submit();
	}

	let downloading = $state(false);
	let downloadError = $state(false);
	/* ---------- validation ---------- */
	type Problem = 'run.requiredEmpty' | 'run.invalidDate' | 'run.invalidNumber';

	/** What is wrong with a field's value, if anything (a wrong format shows at once). */
	function formatProblem(f: Field): Problem | null {
		const v = values[f.id]?.trim();
		if (!v) return null;
		if (f.kind === 'date' && !parseDate(v)) return 'run.invalidDate';
		if (f.kind === 'number' && !parseAmount(v)) return 'run.invalidNumber';
		return null;
	}
	const problemOf = (f: Field): Problem | null =>
		formatProblem(f) ?? (f.required && !resolved[f.id]?.trim() ? 'run.requiredEmpty' : null);

	/** Problems in the steps a download covers; checked before generating. */
	let check = $state<{
		query: string;
		items: { field: Field; step: number; problem: Problem }[];
	} | null>(null);

	function problemsFor(query: string) {
		const only = new URLSearchParams(query).get('step');
		return wf.steps.flatMap((s, step) =>
			only && s.id !== only
				? []
				: s.fields.flatMap((field) => {
						const problem = problemOf(field);
						return problem ? [{ field, step, problem }] : [];
					})
		);
	}

	function goToField(step: number, fieldId: string) {
		go(step);
		requestAnimationFrame(() => document.getElementById(`f-${fieldId}`)?.focus());
	}

	/* ---------- dates ---------- */
	const toIso = (v: string | undefined) => {
		const d = v ? parseDate(v) : null;
		return d ? d.toISOString().slice(0, 10) : '';
	};
	/** A date from the calendar or «Today», written in the style of the field's sample. */
	function setDate(f: Field, iso: string) {
		const d = parseDate(iso);
		if (d) values[f.id] = formatDate(d, dateStyleOf(f.example));
	}
	const todayIso = () => {
		const n = new Date();
		return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
	};

	async function download(query: string, force = false) {
		if (!force) {
			const items = problemsFor(query);
			if (items.length) {
				check = { query, items };
				return;
			}
		}
		check = null;
		downloading = true;
		try {
			await save.flush();
			// documents are built from what the server has: never hand out stale ones
			if (save.pending) {
				downloadError = true;
				return;
			}
			downloadError = false;
			const a = document.createElement('a');
			a.href = `/api/runs/${runId}/generate${query}`;
			a.download = '';
			a.click();
		} finally {
			setTimeout(() => (downloading = false), 800);
		}
	}

	function go(i: number) {
		stepIndex = i;
		docId = null;
		focusedField = null;
	}
</script>

<AppHeader crumbs={[{ href: '/', label: t('nav.processes') }, { href: `/workflows/${wf.id}`, label: wf.name }]}>
	{#snippet title()}
		<input
			class="h-9 w-[min(24rem,50vw)] rounded-lg border border-transparent bg-transparent px-2 text-[17px] font-semibold hover:border-line focus:border-accent focus:bg-surface"
			bind:value={name}
			aria-label={t('run.name')}
		/>
	{/snippet}
	{#snippet actions()}
		<SaveStatus state={save.state} />
		<form bind:this={duplicateForm} method="POST" action="/?/duplicateRun">
			<input type="hidden" name="id" value={runId} />
			<button type="button" class="btn" title={t('run.duplicateHint')} onclick={duplicate}>
				<Icon name="plus" /> {t('run.duplicate')}
			</button>
		</form>
		<button class="btn btn-primary" disabled={!totalDocs || downloading} onclick={() => download('')}>
			<Icon name="download" size={18} /> {t('run.downloadAll')}
		</button>
	{/snippet}
</AppHeader>

<nav aria-label={t('nav.steps')} class="border-b border-line bg-surface">
	<ol class="flex items-center gap-2 overflow-x-auto px-6 py-3">
		{#each wf.steps as s, i (s.id)}
			{@const st = stepState(i)}
			<li class="flex items-center gap-2">
				<button
					class="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm {st === 'current'
						? 'bg-accent-soft font-semibold text-accent-ink'
						: 'hover:bg-sunken'}"
					aria-current={st === 'current' ? 'step' : undefined}
					onclick={() => go(i)}
				>
					<span
						class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold {st === 'current'
							? 'bg-accent text-white'
							: st === 'done'
								? 'bg-inh-line text-white'
								: 'bg-ground text-muted'}"
					>
						{#if st === 'done'}<Icon name="check" size={15} stroke={2.6} /><span class="sr-only">{t('run.done')}</span>{:else}{i + 1}{/if}
					</span>
					<span class="max-w-56 truncate">{s.name}</span>
				</button>
				{#if i < wf.steps.length - 1}<span class="h-px w-6 bg-line" aria-hidden="true"></span>{/if}
			</li>
		{/each}
	</ol>
</nav>

{#if step}
	<div class="flex flex-wrap items-start gap-6 px-6 pt-6 pb-12">
		<section aria-label={t('run.stepData')} class="flex min-w-0 flex-[1_1_440px] flex-col gap-4 lg:max-w-[540px]">
			{#if draft}
				<p class="flex items-start gap-2 rounded-xl bg-inh-soft px-4 py-3 text-sm text-inh-ink" role="status">
					<Icon name="check" size={18} class="mt-0.5" /> {t('run.restored')}
				</p>
			{/if}
			{#if downloadError}
				<p class="flex items-start gap-2 rounded-xl bg-own-soft px-4 py-3 text-sm text-own-ink" role="alert">
					<Icon name="alert" size={18} class="mt-0.5" />
					{t('run.serverDown')}
				</p>
			{/if}
			<div>
				<p class="text-[13px] font-semibold text-muted">{t('run.stepOf', { n: stepIndex + 1, total: wf.steps.length })}</p>
				<h1 class="text-2xl font-bold tracking-tight">{step.name}</h1>
			</div>

			{#if stepRoles.length}
				<section class="card grid gap-3 p-5" aria-labelledby="dir-title">
					<div class="flex items-center gap-2">
						<h2 id="dir-title" class="section-title flex-1">{t('run.directory')}</h2>
						<a href="/directory" class="text-[13px] font-semibold text-accent no-underline hover:underline">{t('run.dirManage')}</a>
					</div>
					{#each stepRoles as role (role.kind + role.role)}
						{@const chosen = matchingEntry(directory, role, values)}
						{@const options = directory.filter((e) => e.kind === role.kind)}
						<div>
							<div class="flex gap-1.5">
								<label class="min-w-0 flex-1">
									<span class="label flex items-center gap-1.5">
										<Icon name={role.kind === 'person' ? 'user' : 'building'} size={14} />
										{role.role}
									</span>
									<select class="input" value={chosen?.id ?? ''} onchange={(e) => pick(role, e.currentTarget.value)}>
										<option value="" disabled={!!chosen}>{options.length ? t('run.pickEntry', { role: role.role }) : t('run.dirEmpty')}</option>
										{#each options as e (e.id)}
											<option value={e.id}>{e.attrs.name}{e.kind === 'person' && e.attrs.position ? ` — ${e.attrs.position}` : ''}</option>
										{/each}
									</select>
								</label>
								<button
									type="button"
									class="btn btn-icon mt-auto h-11 w-11 shrink-0"
									title={t('run.saveToDirectoryHint', { role: role.role })}
									onclick={() => saveToDirectory(role)}
								>
									<Icon name="book" size={18} /><span class="sr-only">{t('run.saveToDirectory')}</span>
								</button>
							</div>
							{#if dirNotice?.role === role.role}
								<p class="mt-1.5 flex items-center gap-1.5 text-[13px] {dirNotice.error ? 'text-danger' : 'text-inh-ink'}" role="status">
									<Icon name={dirNotice.error ? 'alert' : 'check'} size={14} />
									{dirNotice.text}
								</p>
							{/if}
						</div>
					{/each}
				</section>
			{/if}

			<div class="card grid gap-5 p-5">
				{#if !step.fields.length}
					<p class="text-sm text-muted">
						{t('run.nothingToType')}
					</p>
				{/if}
				{#each step.fields as f (f.id)}
					{@const auto = isAuto(f)}
					{@const problem = formatProblem(f)}
					<div>
						<label for="f-{f.id}" class="label flex items-center gap-2">
							<span>
								{f.label}{#if f.required}<span class="text-danger" aria-hidden="true">&nbsp;★</span><span class="sr-only">({t('run.requiredMark')})</span>{/if}
							</span>
							{#if f.directory}<span class="flex items-center gap-1 rounded-md bg-sunken px-1.5 py-px text-[11px] font-semibold text-muted" title={t('run.directory')}><Icon name="book" size={11} />{f.directory.role}</span>{/if}
							{#if auto}<span class="rounded-md bg-inh-soft px-1.5 py-px text-[11px] font-bold tracking-wide text-inh-ink uppercase">{t('run.auto')}</span>{/if}
						</label>
						{#if f.kind === 'gender'}
							<select
								id="f-{f.id}"
								class="input"
								bind:value={values[f.id]}
								onfocus={() => (focusedField = f.id)}
							>
								<option value="">{auto ? resolved[f.id] || t('field.genderChoose') : t('field.genderChoose')}</option>
								<option value="m">{t('field.genderM')}</option>
								<option value="f">{t('field.genderF')}</option>
								<option value="x">{t('field.genderX')}</option>
							</select>
						{:else if f.kind === 'date'}
							<div class="flex gap-1.5">
								<input
									id="f-{f.id}"
									class="input"
									class:border-danger={problem}
									aria-invalid={!!problem}
									aria-describedby={problem ? `p-${f.id}` : undefined}
									bind:value={values[f.id]}
									placeholder={auto ? resolved[f.id] : t('run.example', { example: f.example })}
									onfocus={() => (focusedField = f.id)}
								/>
								<label class="btn btn-icon relative h-11 w-11 shrink-0 overflow-hidden" title={t('run.pickDate')}>
									<Icon name="calendar" size={18} />
									<span class="sr-only">{t('run.pickDate')}</span>
									<input
										type="date"
										class="absolute inset-0 cursor-pointer opacity-0"
										value={toIso(values[f.id] || resolved[f.id])}
										onclick={(e) => e.currentTarget.showPicker?.()}
										onchange={(e) => setDate(f, e.currentTarget.value)}
									/>
								</label>
								<button type="button" class="btn shrink-0" onclick={() => setDate(f, todayIso())}>{t('run.today')}</button>
							</div>
						{:else if f.kind === 'number'}
							<input
								id="f-{f.id}"
								class="input"
								class:border-danger={problem}
								inputmode="decimal"
								aria-invalid={!!problem}
								aria-describedby={problem ? `p-${f.id}` : undefined}
								bind:value={values[f.id]}
								placeholder={auto ? resolved[f.id] : t('run.example', { example: f.example })}
								onfocus={() => (focusedField = f.id)}
							/>
						{:else if f.multiline}
							<textarea
								id="f-{f.id}"
								class="input min-h-24"
								bind:value={values[f.id]}
								placeholder={auto ? resolved[f.id] : t('run.example', { example: f.example })}
								onfocus={() => (focusedField = f.id)}
							></textarea>
						{:else}
							<input
								id="f-{f.id}"
								class="input"
								bind:value={values[f.id]}
								placeholder={auto ? resolved[f.id] : t('run.example', { example: f.example })}
								onfocus={() => (focusedField = f.id)}
							/>
						{/if}
						{#if problem}
							<p id="p-{f.id}" class="mt-1.5 flex items-center gap-1.5 text-[13px] text-danger">
								<Icon name="alert" size={14} />
								{t(problem, { example: f.example })}
							</p>
						{/if}
						{#if f.defaultFrom}
							<div class="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-muted">
								{#if auto}
									<span class="flex-1">{t('run.autoFrom', { source: autoHint(f) })}</span>
									<button class="font-semibold text-accent hover:underline" onclick={() => (values[f.id] = resolved[f.id])}>
										{t('run.override')}
									</button>
								{:else}
									<span class="flex-1">{t('run.manual')}</span>
									<button class="font-semibold text-accent hover:underline" onclick={() => (values[f.id] = '')}>
										{t('run.backToAuto')}
									</button>
								{/if}
							</div>
						{/if}
					</div>
				{/each}
			</div>

			{#if inherited.length}
				<section class="card p-5">
					<h2 class="section-title mb-3">{t('run.inherited')}</h2>
					<dl class="grid gap-y-2.5 text-sm">
						{#each inherited as o (o.field.id)}
							<div class="grid grid-cols-[minmax(0,11rem)_1fr_auto] items-baseline gap-3">
								<dt class="text-muted">{o.field.label}</dt>
								<dd class="min-w-0 font-paper text-base break-words whitespace-pre-wrap">
									{#if resolved[o.field.id]}{resolved[o.field.id]}{:else}<span class="font-sans text-sm text-danger">{t('run.notFilled')}</span>{/if}
								</dd>
								<button class="text-[13px] font-semibold text-accent hover:underline" onclick={() => go(o.stepIndex)}>
									{t('run.stepLink', { n: o.stepIndex + 1 })}
								</button>
							</div>
						{/each}
					</dl>
				</section>
			{/if}

			{#if check}
				<section class="rounded-2xl border border-danger/30 bg-danger-soft p-5 text-sm" role="alert" aria-labelledby="check-title">
					<h2 id="check-title" class="mb-2 flex items-center gap-2 font-bold text-danger">
						<Icon name="alert" size={18} />
						{t('run.checkTitle')}
					</h2>
					<ul class="mb-4 grid gap-1">
						{#each check.items as item (item.field.id)}
							<li>
								<button class="text-left text-ink underline-offset-2 hover:underline" onclick={() => goToField(item.step, item.field.id)}>
									{t('run.checkItem', { field: item.field.label, problem: t(item.problem, { example: item.field.example }) })}
								</button>
							</li>
						{/each}
					</ul>
					<div class="flex flex-wrap justify-end gap-2">
						<button class="btn" onclick={() => (check = null)}>{t('common.cancel')}</button>
						<button class="btn btn-danger bg-surface" onclick={() => download(check!.query, true)}>{t('run.generateAnyway')}</button>
					</div>
				</section>
			{/if}

			<section class="card p-5">
				<h2 class="section-title mb-3">{t('run.stepDocs')}</h2>
				{#if emptyIn(stepIndex)}
					<p class="mb-3 flex items-center gap-2 rounded-[10px] bg-own-soft px-3 py-2 text-[13px] text-own-ink">
						<Icon name="alert" /> {t('run.emptyFields', { n: emptyIn(stepIndex) })}
					</p>
				{/if}
				<ul class="mb-4 grid gap-2">
					{#each step.docs as d (d.id)}
						<li class="flex items-center gap-3 rounded-[10px] border border-line-soft p-2.5 text-sm">
							<Icon name="file" size={18} class="text-muted" />
							<span class="min-w-0 flex-1 truncate">{d.name}</span>
							<button class="btn btn-sm" disabled={downloading} onclick={() => download(`?step=${step.id}&doc=${d.id}`)}>
								<Icon name="download" /> .{d.format ?? 'docx'}
							</button>
						</li>
					{/each}
				</ul>
				<div class="flex flex-wrap justify-between gap-2">
					<button class="btn" disabled={stepIndex === 0} onclick={() => go(stepIndex - 1)}>
						<Icon name="chevron-left" /> {t('run.back')}
					</button>
					<div class="flex flex-wrap gap-2">
						{#if step.docs.length > 1}
							<button class="btn" disabled={downloading} onclick={() => download(`?step=${step.id}`)}>{t('run.allStepDocs')}</button>
						{/if}
						{#if stepIndex < wf.steps.length - 1}
							<button class="btn btn-primary" onclick={() => go(stepIndex + 1)}>{t('run.next')} <Icon name="chevron" /></button>
						{:else}
							<button class="btn btn-primary" disabled={downloading} onclick={() => download('')}>
								<Icon name="download" /> {t('run.downloadEverything')}
							</button>
						{/if}
					</div>
				</div>
			</section>
		</section>

		<section aria-label={t('run.preview')} class="min-w-0 flex-[999_1_560px]">
			<div class="mb-3 flex flex-wrap items-center gap-3">
				<h2 class="section-title">{t('run.preview')}</h2>
				{#if step.docs.length > 1}
					<div class="segmented" role="tablist" aria-label={t('run.stepDocs')}>
						{#each step.docs as d (d.id)}
							<button role="tab" aria-selected={d.id === doc?.id} class="max-w-56 truncate" onclick={() => (docId = d.id)}>{d.name}</button>
						{/each}
					</div>
				{/if}
				<span class="flex-1"></span>
				<span class="flex items-center gap-3 text-[13px] text-muted">
					<span class="flex items-center gap-1.5"><span class="h-3 w-4 rounded-sm bg-accent-soft shadow-[inset_0_-2px_0_color-mix(in_srgb,var(--color-accent)_55%,transparent)]"></span>{t('run.legendValue')}</span>
					<span class="flex items-center gap-1.5"><span class="h-3 w-4 rounded-sm border border-dashed border-own-line bg-own-soft"></span>{t('run.legendEmpty')}</span>
				</span>
			</div>
			{#if filled}
				<DocPreview preview={filled.preview} ranges={filled.ranges} {active} />
			{:else}
				<p class="card p-6 text-sm text-muted">{t('run.noDocs')}</p>
			{/if}
		</section>
	</div>
{/if}
