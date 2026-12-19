import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { events } from '$lib/server/db/schema';
import { getSchedule } from '$lib/server/queue';
import { CODE_REGEX, SESSION_KEY } from '$lib/types';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params, cookies, url }) => {
	if (!CODE_REGEX.test(params.eventCode)) error(404, 'Event not found.');
	const [event] = await locals.db
		.select({ status: events.status, requestsOpen: events.requestsOpen })
		.from(events)
		.where(eq(events.code, params.eventCode));
	if (!event) error(404, 'Event not found.');
	const session = cookies.get(SESSION_KEY);
	let waits: Record<number, string> | undefined;
	if (session && url.searchParams.has('waits')) {
		const { pending, deferred, done } = await getSchedule(locals.db, params.eventCode);
		waits = {};
		for (const song of pending) if (song.sessionId === session) waits[song.id] = song.wait;
		for (const song of deferred)
			if (song.sessionId === session) waits[song.id] = 'Deferred · Check with the host';
		for (const song of done) if (song.sessionId === session) waits[song.id] = 'Completed';
	}
	return json(
		{ active: event.status === 'active', requestsOpen: event.requestsOpen, waits },
		{ headers: { 'cache-control': 'no-store' } }
	);
};
