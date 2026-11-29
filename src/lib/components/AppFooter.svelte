<script lang="ts">
	import { useI18n } from '#lib/i18n/index.js';

	const { t } = useI18n();

	/* Plain text links: no external images or scripts, so nothing is loaded from these sites
	   unless someone clicks a link (the app stays fully offline). */
	const LINKS = [
		{ name: 'GitHub', href: 'https://github.com/DmytroKondrashov' },
		{ name: 'LinkedIn', href: 'https://www.linkedin.com/in/dmytro-kondrashov-a31148199/' },
		{ name: 'npm', href: 'https://www.npmjs.com/~dmytrokondrashov' }
	];
</script>

<footer aria-label={t('footer.label')} class="border-t border-line bg-surface">
	<div
		class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-6 py-4 text-[13px] text-muted"
	>
		<p>
			<span class="font-semibold text-ink">Dokstep {__APP_VERSION__}</span>
			· {t('footer.author')}
			<span class="hidden sm:inline">· {t('footer.tagline')}</span>
		</p>
		<nav aria-label={t('footer.links')}>
			<ul class="flex flex-wrap gap-x-4 gap-y-1">
				{#each LINKS as l (l.name)}
					<li>
						<a
							href={l.href}
							target="_blank"
							rel="noopener noreferrer"
							aria-label={t('footer.newTab', { name: l.name })}
							class="font-medium text-ink-2 hover:text-accent">{l.name}</a
						>
					</li>
				{/each}
			</ul>
		</nav>
	</div>
</footer>
