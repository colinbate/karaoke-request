import { getQueueData } from '#lib/server/queue.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params, url }) => {
	const data = await getQueueData(locals.db, params.eventCode, url);
	return Response.json(data, { headers: { 'cache-control': 'no-store' } });
};
