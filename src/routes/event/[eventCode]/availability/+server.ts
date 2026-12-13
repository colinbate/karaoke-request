import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { events } from '$lib/server/db/schema';
import { CODE_REGEX } from '$lib/types';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params }) => {
	if (!CODE_REGEX.test(params.eventCode)) error(404, 'Event not found.');
	const [event] = await locals.db
		.select({ status: events.status, requestsOpen: events.requestsOpen })
		.from(events)
		.where(eq(events.code, params.eventCode));
	if (!event) error(404, 'Event not found.');
	return json(
		{ active: event.status === 'active', requestsOpen: event.requestsOpen },
		{ headers: { 'cache-control': 'no-store' } }
	);
};
