/// <reference types="vitest/config" />
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vite';

/** Shown in the footer; read from package.json at build time. */
const { version } = JSON.parse(readFileSync('./package.json', 'utf-8'));

export default defineConfig({
	define: { __APP_VERSION__: JSON.stringify(version) },
	plugins: [
		tailwindcss(),
		sveltekit({
			preprocess: vitePreprocess(),
			adapter: adapter({ out: 'build', precompress: true })
		})
	],
	// shevchenko loads a TensorFlow model; keep it out of the SSR bundle.
	ssr: { external: ['shevchenko'] },
	// Vitest otherwise resolves svelte's server build, where effects never run.
	resolve: process.env.VITEST ? { conditions: ['browser'] } : undefined,
	test: {
		include: ['tests/**/*.test.ts'],
		// keep tests away from the real ./data database
		env: { DATA_DIR: join(tmpdir(), 'dokstep-test') }
	}
});
