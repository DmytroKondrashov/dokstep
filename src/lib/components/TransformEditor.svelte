<script lang="ts">
	import {
		CASES,
		DATE_FORMATS,
		DECLINE_AS,
		LETTER_CASES,
		NAME_FORMATS_PLAIN,
		NAME_FORMATS_UK,
		cleanTransform
	} from '#lib/transform.js';
	import { CURRENCIES } from '#lib/numwords.js';
	import { useI18n } from '#lib/i18n/index.js';
	import type { Gender, Transform } from '#lib/types.js';

	interface Props {
		value: Transform | undefined;
		onchange: (t: Transform | undefined) => void;
	}

	let { value, onchange }: Props = $props();
	const { t } = useI18n();

	const tf = $derived(value ?? {});
	const set = (patch: Partial<Transform>) => onchange(cleanTransform({ ...tf, ...patch }));
	const caseId = $derived(tf.case ?? 'nom');
	const hasExtra = $derived(!!(tf.letter || tf.addDays || tf.dateFormat));
	const hasGender = $derived(!!tf.byGender);

	const setGender = (g: Gender, text: string) => set({ byGender: { ...tf.byGender, [g]: text } });

	/** Ready-made masculine / feminine / neutral texts. */
	const GENDER_PRESETS: [string, string, string][] = [
		['he', 'she', 'they'],
		['He', 'She', 'They'],
		['him', 'her', 'them'],
		['his', 'her', 'their'],
		['himself', 'herself', 'themselves'],
		['Mr', 'Ms', 'Mx'],
		['він', 'вона', ''],
		['його', 'її', ''],
		['йому', 'їй', ''],
		['ним', 'нею', ''],
		['пан', 'пані', ''],
		['ознайомлений', 'ознайомлена', 'ознайомлений(-а)']
	];
	const presetLabel = (p: string[]) => p.filter(Boolean).join(' / ');
</script>

<div class="grid gap-3">
	<fieldset>
		<legend class="label">{t('tf.caseLegend')}</legend>
		<div class="grid grid-cols-7 gap-1">
			{#each CASES as c (c.id)}
				<button
					type="button"
					title={t(c.label)}
					aria-label={t(c.label)}
					aria-pressed={caseId === c.id}
					class="h-9 cursor-pointer rounded-lg border text-sm font-semibold {caseId === c.id
						? 'border-accent bg-accent text-white'
						: 'border-line bg-surface text-ink-2 hover:bg-sunken'}"
					onclick={() => set({ case: c.id })}>{t(`tf.abbr.${c.id}`)}</button
				>
			{/each}
		</div>
		{#if caseId !== 'nom'}
			<div class="mt-2 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
				{t('tf.declineAsLabel')}
				{#each DECLINE_AS as d (d.id)}
					<button type="button" class="pill h-7" aria-pressed={(tf.declineAs ?? 'name') === d.id} onclick={() => set({ declineAs: d.id })}>
						{t(d.label)}
					</button>
				{/each}
			</div>
		{/if}
	</fieldset>

	<fieldset>
		<legend class="label">{t('tf.nameFormat')}</legend>
		<div class="grid gap-2">
			<div class="flex flex-wrap gap-1.5">
				<button type="button" class="pill" aria-pressed={(tf.nameFormat ?? 'full') === 'full'} onclick={() => set({ nameFormat: 'full' })}>
					{t('tf.name.full')}
				</button>
				<button type="button" class="pill" aria-pressed={!!tf.possessive} onclick={() => set({ possessive: !tf.possessive })}>
					{t('tf.possessive')}
				</button>
			</div>
			{#each [{ title: 'tf.nameStyleUk', list: NAME_FORMATS_UK }, { title: 'tf.nameStylePlain', list: NAME_FORMATS_PLAIN }] as const as group (group.title)}
				<div>
					<div class="mb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">{t(group.title)}</div>
					<div class="flex flex-wrap gap-1.5">
						{#each group.list as f (f.id)}
							<button type="button" class="pill" aria-pressed={tf.nameFormat === f.id} onclick={() => set({ nameFormat: f.id })}>
								{t(f.label)}
							</button>
						{/each}
					</div>
				</div>
			{/each}
		</div>
	</fieldset>

	<details open={!!tf.words}>
		<summary class="cursor-pointer text-[13px] font-semibold text-ink-2 select-none">
			{t('tf.words')}{tf.words ? t('tf.changed') : ''}
		</summary>
		<div class="mt-2.5 grid grid-cols-2 gap-2">
			<label>
				<span class="label">{t('tf.wordsLang')}</span>
				<select
					class="input h-9"
					value={tf.words ?? ''}
					onchange={(e) => set({ words: (e.currentTarget.value || undefined) as Transform['words'] })}
				>
					<option value="">{t('tf.wordsNone')}</option>
					<option value="en">{t('tf.wordsEn')}</option>
					<option value="uk">{t('tf.wordsUk')}</option>
				</select>
			</label>
			<label>
				<span class="label">{t('tf.currency')}</span>
				<select
					class="input h-9"
					value={tf.currency ?? ''}
					disabled={!tf.words}
					onchange={(e) => set({ currency: (e.currentTarget.value || undefined) as Transform['currency'] })}
				>
					<option value="">{t('tf.currencyNone')}</option>
					{#each CURRENCIES as c (c)}<option value={c}>{c}</option>{/each}
				</select>
			</label>
			<p class="col-span-2 text-[12px] text-muted">{t('tf.wordsHelp')}</p>
		</div>
	</details>

	<details open={hasGender}>
		<summary class="cursor-pointer text-[13px] font-semibold text-ink-2 select-none">
			{t('tf.gender')}{hasGender ? t('tf.changed') : ''}
		</summary>
		<div class="mt-2.5 grid gap-2">
			<p class="text-[12px] text-muted">{t('tf.genderHelp')}</p>
			<label>
				<span class="label">{t('tf.genderPreset')}</span>
				<select
					class="input h-9"
					value=""
					onchange={(e) => {
						const p = GENDER_PRESETS[Number(e.currentTarget.value)];
						if (p) set({ byGender: { m: p[0], f: p[1], x: p[2] } });
						e.currentTarget.value = '';
					}}
				>
					<option value="">{t('tf.genderPresetChoose')}</option>
					{#each GENDER_PRESETS as p, i (i)}<option value={i}>{presetLabel(p)}</option>{/each}
				</select>
			</label>
			<div class="grid grid-cols-3 gap-2">
				{#each [{ g: 'm', key: 'tf.genderM' }, { g: 'f', key: 'tf.genderF' }, { g: 'x', key: 'tf.genderX' }] as const as o (o.g)}
					<label>
						<span class="label">{t(o.key)}</span>
						<input class="input h-9" value={tf.byGender?.[o.g] ?? ''} oninput={(e) => setGender(o.g, e.currentTarget.value)} />
					</label>
				{/each}
			</div>
			{#if hasGender}
				<button type="button" class="btn btn-sm btn-ghost justify-self-start" onclick={() => set({ byGender: undefined })}>
					{t('tf.genderClear')}
				</button>
			{/if}
		</div>
	</details>

	<details class="group" open={hasExtra}>
		<summary class="cursor-pointer text-[13px] font-semibold text-ink-2 select-none">
			{t('tf.more')}{hasExtra ? t('tf.changed') : ''}
		</summary>
		<div class="mt-2.5 grid gap-3">
			<fieldset>
				<legend class="label">{t('tf.letterCase')}</legend>
				<div class="flex flex-wrap gap-1.5">
					<button type="button" class="pill" aria-pressed={!tf.letter} onclick={() => set({ letter: undefined })}>{t('tf.unchanged')}</button>
					{#each LETTER_CASES as l (l.id)}
						<button type="button" class="pill" aria-pressed={tf.letter === l.id} onclick={() => set({ letter: l.id })}>{t(l.label)}</button>
					{/each}
				</div>
			</fieldset>
			<div class="grid grid-cols-[7rem_1fr] gap-2">
				<label>
					<span class="label">{t('tf.daysShift')}</span>
					<input
						class="input h-9"
						type="number"
						value={tf.addDays ?? ''}
						placeholder="0"
						oninput={(e) => set({ addDays: Number(e.currentTarget.value) || undefined })}
					/>
				</label>
				<label>
					<span class="label">{t('tf.dateFormat')}</span>
					<select
						class="input h-9"
						value={tf.dateFormat ?? ''}
						onchange={(e) => set({ dateFormat: (e.currentTarget.value || undefined) as Transform['dateFormat'] })}
					>
						<option value="">{t('tf.dateAsIs')}</option>
						{#each DATE_FORMATS as d (d.id)}<option value={d.id}>{d.example}</option>{/each}
					</select>
				</label>
			</div>
		</div>
	</details>
</div>
