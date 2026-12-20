import { and, eq, sql } from 'drizzle-orm';
import { events } from './db/schema.ts';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

export function requestUrl(event: { code: string; venueCode: string | null }, url: URL) {
	return new URL(`/event/${event.venueCode ?? event.code}`, url).toString();
}

// Only the venue's printed code follows the current event. Other codes stay event-specific.
export async function resolveEvent<Result>(db: BaseSQLiteDatabase<'async', Result>, code: string) {
	const active = db
		.select({ code: events.code })
		.from(events)
		.where(and(eq(events.venueCode, code), eq(events.status, 'active')));
	const [event] = await db
		.select({
			code: events.code,
			name: events.name,
			status: events.status,
			hideExplicit: events.hideExplicit,
			requestsOpen: events.requestsOpen,
			venueCode: events.venueCode,
			venueName: events.venueName,
		})
		.from(events)
		.where(eq(events.code, sql`coalesce(${active}, ${code})`));
	return event;
}
