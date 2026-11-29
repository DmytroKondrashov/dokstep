<script lang="ts">
	import AppHeader from '#lib/components/AppHeader.svelte';
	import HowSteps from '#lib/components/HowSteps.svelte';
	import Icon, { type IconName } from '#lib/components/Icon.svelte';
	import { useI18n } from '#lib/i18n/index.js';
	import type { Key } from '#lib/i18n/translate.js';

	const { t } = useI18n();

	const TERMS: [Key, Key][] = [
		['help.process', 'help.processText'],
		['help.step', 'help.stepText'],
		['help.sample', 'help.sampleText'],
		['help.field', 'help.fieldText'],
		['help.case', 'help.caseText'],
		['help.directory', 'help.directoryText']
	];
	const SECTIONS: { icon: IconName; title: Key; items: Key[] }[] = [
		{
			icon: 'pencil',
			title: 'help.marking',
			items: ['help.marking1', 'help.marking2', 'help.marking3', 'help.marking4']
		},
		{
			icon: 'sparkle',
			title: 'help.transforms',
			items: ['help.transforms1', 'help.transforms2', 'help.transforms3', 'help.transforms4']
		},
		{
			icon: 'check',
			title: 'help.filling',
			items: ['help.filling1', 'help.filling2', 'help.filling3', 'help.filling4', 'help.filling5']
		},
		{ icon: 'file', title: 'help.files', items: ['help.files1', 'help.files2', 'help.files3'] },
		{
			icon: 'database',
			title: 'help.data',
			items: ['help.data1', 'help.data2', 'help.data3', 'help.data4']
		}
	];
</script>

<svelte:head><title>{t('nav.help')} · Dokstep</title></svelte:head>

<AppHeader crumbs={[{ href: '/', label: t('nav.processes') }, { label: t('nav.help') }]} />

<main class="mx-auto w-full max-w-5xl flex-1 px-6 pt-8 pb-16">
	<h1 class="mb-2 text-3xl font-bold tracking-tight">{t('help.title')}</h1>
	<p class="mb-6 max-w-3xl text-[15px] text-muted">{t('help.intro')}</p>
	<HowSteps />
	<form method="POST" action="/?/createDemo" class="mt-5">
		<button class="btn btn-primary"><Icon name="sparkle" /> {t('guide.tryDemo')}</button>
	</form>

	<section class="mt-10" aria-labelledby="terms-title">
		<h2 id="terms-title" class="mb-3 text-xl font-bold tracking-tight">{t('help.terms')}</h2>
		<dl class="card grid gap-x-6 gap-y-3 p-5 sm:grid-cols-[minmax(8rem,auto)_1fr]">
			{#each TERMS as [term, text] (term)}
				<dt class="font-semibold">{t(term)}</dt>
				<dd class="text-sm leading-relaxed text-muted">{t(text)}</dd>
			{/each}
		</dl>
		<p class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-muted">
			<span class="chip chip-own">{t('help.legendOwn')}</span>
			<span class="chip chip-inh">{t('help.legendInh')}</span>
			<span class="chip chip-hint">{t('help.legendHint')}</span>
		</p>
	</section>

	<div class="mt-10 grid gap-5 md:grid-cols-2">
		{#each SECTIONS as s (s.title)}
			<section class="card p-5">
				<h2 class="mb-3 flex items-center gap-2 text-lg font-bold tracking-tight">
					<Icon name={s.icon} size={18} class="text-accent" />
					{t(s.title)}
				</h2>
				<ul class="grid list-disc gap-2 pl-5 text-sm leading-relaxed text-muted marker:text-faint">
					{#each s.items as item (item)}
						<li>{t(item)}</li>
					{/each}
				</ul>
			</section>
		{/each}
	</div>
</main>
