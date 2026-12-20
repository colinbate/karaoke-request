import adapter from '@sveltejs/adapter-cloudflare';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),

	kit: {
		adapter: adapter({
			// Workers AI otherwise starts a remote preview session on the first page load.
			platformProxy: { remoteBindings: process.env.KARAOKE_REMOTE_AI === '1' },
		}),
	},
};

export default config;
