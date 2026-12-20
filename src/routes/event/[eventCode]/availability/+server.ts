import { and, eq, count } from 'drizzle-orm';
import { requests } from '#lib/server/db/schema.ts';
import { resolveEvent } from '#lib/server/venue.ts';
import { error } from '@sveltejs/kit';
import { getSchedule } from '#lib/server/queue.ts';
import { CODE_REGEX, SESSION_KEY } from '#lib/types.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params, cookies, url }) => {
	if (!CODE_REGEX.test(params.eventCode)) error(404, 'Event not found.');
	const event = await resolveEvent(locals.db, params.eventCode);
	if (!event) error(404, 'Event not found.');
	const eventCode = event.code;
	const session = url.searchParams.has('kiosk') ? undefined : cookies.get(SESSION_KEY);
	let waits: Record<number, string> | undefined;
	let declinedCount = 0;
	if (session && url.searchParams.has('requests')) {
		const [row] = await locals.db
			.select({ total: count() })
			.from(requests)
			.where(
				and(
					eq(requests.eventCode, eventCode),
					eq(requests.sessionId, session),
					eq(requests.declined, true)
				)
			);
		declinedCount = row.total;
	}
	if (session && url.searchParams.has('waits')) {
		const { pending, deferred, done } = await getSchedule(locals.db, eventCode);
		waits = {};
		for (const song of pending) if (song.sessionId === session) waits[song.id] = song.wait;
		for (const song of deferred)
			if (song.sessionId === session) waits[song.id] = 'Deferred · Check with the host';
		for (const song of done) if (song.sessionId === session) waits[song.id] = 'Completed';
	}
	return Response.json(
		{
			eventCode,
			declinedCount,
			hideExplicit: event.hideExplicit,
			active: event.status === 'active',
			requestsOpen: event.requestsOpen,
			waits,
		},
		{ headers: { 'cache-control': 'no-store' } }
	);
};
