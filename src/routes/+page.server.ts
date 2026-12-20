import type { PageServerLoad } from './$types';
import { events } from '#lib/server/db/schema.ts';
import { eq, sql } from 'drizzle-orm';

export const load: PageServerLoad = async ({ locals }) => {
	const activeEvents = await locals.db
		.select({
			id: events.id,
			code: sql<string>`coalesce(${events.venueCode}, ${events.code})`,
			name: events.name,
		})
		.from(events)
		.where(eq(events.status, 'active'))
		.all();

	return { events: activeEvents };
};
