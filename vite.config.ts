import adapter from '@sveltejs/adapter-cloudflare';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { readFileSync } from 'node:fs';
import { explicitTracks } from './src/lib/moderation.ts';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	define: {
		__EXPLICIT_TRACKS__: JSON.stringify(
			explicitTracks(
				JSON.parse(readFileSync(new URL('./static/songs.json', import.meta.url), 'utf8'))
			)
		),
	},
	plugins: [
		tailwindcss(),
		sveltekit({
			preprocess: vitePreprocess(),
			adapter: adapter(),
		}),
	],
});
