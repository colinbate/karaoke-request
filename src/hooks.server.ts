import type { Handle } from '@sveltejs/kit/hooks';
import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { getDb } from '#lib/server/db/index.ts';

export const handle: Handle = async ({ event, resolve }) => {
	if (!env.DB) {
		return error(500, 'No database available');
	}
	event.locals.db = getDb(env.DB);
	return resolve(event);
};
