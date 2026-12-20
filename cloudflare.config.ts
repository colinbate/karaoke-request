import { bindings, defineConfig } from 'cf/config';

// The SvelteKit adapter supplies the Worker entrypoint and the static assets directory.
export default defineConfig({
	worker: {
		name: 'karaoke-request',
		compatibilityDate: '2025-12-12',
		compatibilityFlags: ['nodejs_als'],
		domains: ['karaoke.cbate.com', 'karaoke.bate.dev'],
		observability: { enabled: true },
		env: {
			ASSETS: bindings.assets(),
			// Workers AI has no local simulator, so dev connects to Cloudflare for it.
			AI: bindings.ai({ dev: { remote: true } }),
			AI_GATEWAY_ID: bindings.text('default'),
			DB: bindings.d1({
				name: 'karaoke-request',
				id: '66546591-8531-42f5-9e62-f873e9cf9a14',
			}),
		},
	},
});
