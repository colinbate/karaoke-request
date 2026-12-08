import { json } from '@sveltejs/kit';
import { getQueueData } from '$lib/server/queue';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params, url }) => {
	const data = await getQueueData(locals.db, params.eventCode, url);
	return json(data, { headers: { 'cache-control': 'no-store' } });
};
