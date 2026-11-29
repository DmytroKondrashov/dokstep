<script lang="ts">
	import '../app.css';
	import { untrack } from 'svelte';
	import AppFooter from '#lib/components/AppFooter.svelte';
	import { setI18n } from '#lib/i18n/index.js';

	let { data, children } = $props();

	const i18n = setI18n(untrack(() => data.lang));
	const { t } = i18n;
</script>

<svelte:head>
	<title>{t('app.title')}</title>
</svelte:head>

<div class="flex min-h-screen flex-col">
	<div class="flex-1">{@render children()}</div>
	<AppFooter />
</div>
