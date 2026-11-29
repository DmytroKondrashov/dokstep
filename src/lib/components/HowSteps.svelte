<script lang="ts">
	import { useI18n } from '#lib/i18n/index.js';
	import Icon, { type IconName } from './Icon.svelte';

	const { t } = useI18n();
	const STEPS = [
		{ icon: 'upload', title: 'guide.s1', text: 'guide.s1Text', tone: 'bg-sunken text-ink' },
		{
			icon: 'pencil',
			title: 'guide.s2',
			text: 'guide.s2Text',
			tone: 'bg-accent-soft text-accent-ink'
		},
		{ icon: 'file', title: 'guide.s3', text: 'guide.s3Text', tone: 'bg-inh-soft text-inh-ink' },
		{ icon: 'download', title: 'guide.s4', text: 'guide.s4Text', tone: 'bg-accent text-white' }
	] as const satisfies { icon: IconName; title: string; text: string; tone: string }[];
</script>

<ol class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
	{#each STEPS as s, i (s.title)}
		<li class="flex flex-col gap-2.5 rounded-xl border border-line-soft bg-surface p-4">
			<span class="flex items-center gap-2.5">
				<span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl {s.tone}">
					<Icon name={s.icon} size={20} />
				</span>
				<span class="text-[13px] font-bold text-muted">{i + 1}</span>
			</span>
			<h3 class="font-semibold">{t(s.title)}</h3>
			<p class="text-sm leading-relaxed text-muted">{t(s.text)}</p>
		</li>
	{/each}
</ol>
