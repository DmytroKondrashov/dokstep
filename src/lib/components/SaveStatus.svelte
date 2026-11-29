<script lang="ts">
	import type { SaveState } from '#lib/autosave.svelte.js';
	import { useI18n } from '#lib/i18n/index.js';
	import Icon from './Icon.svelte';

	let { state }: { state: SaveState } = $props();
	const { t } = useI18n();
</script>

<span class="flex items-center gap-1.5 text-sm" role="status">
	{#if state === 'saved'}
		<span class="flex items-center gap-1.5 text-inh-ink"><Icon name="check" stroke={2.4} /> {t('save.saved')}</span>
	{:else if state === 'error' || state === 'offline'}
		<span
			class="flex items-center gap-1.5 text-own-ink"
			title={t('save.errorHint')}
		>
			<Icon name="alert" />
			{t(state === 'offline' ? 'save.offline' : 'save.error')}
		</span>
	{:else}
		<span class="text-muted">{t('save.saving')}</span>
	{/if}
</span>
