import type { PageServerLoad, Actions } from './$types';
import { fail } from '@sveltejs/kit';
import { events, requests } from '#lib/server/db/schema.ts';
import { CODE_REGEX } from '#lib/types.ts';
import { eq, desc, sql, and, isNull } from 'drizzle-orm';
import { randomid } from '#lib/random.ts';
import { isEventStatus } from '#lib/statuses.ts';

export const load: PageServerLoad = async ({ locals }) => {
	const doneCount = sql<number>`
    COALESCE(SUM(CASE WHEN ${requests.status} = 'done' THEN 1 ELSE 0 END), 0)
  `.as('doneCount');

	const pendingCount = sql<number>`
    COALESCE(SUM(CASE WHEN ${requests.status} = 'pending' THEN 1 ELSE 0 END), 0)
  `.as('pendingCount');

	const rows = await locals.db
		.select({
			id: events.id,
			code: events.code,
			venueCode: events.venueCode,
			venueName: events.venueName,
			name: events.name,
			status: events.status,
			requestsOpen: events.requestsOpen,
			eventDate: events.eventDate,
			createdAt: events.createdAt,
			doneCount,
			pendingCount,
		})
		.from(events)
		.leftJoin(requests, eq(requests.eventCode, events.code))
		.groupBy(
			events.id,
			events.code,
			events.venueCode,
			events.venueName,
			events.name,
			events.status,
			events.requestsOpen,
			events.eventDate,
			events.createdAt
		)
		.orderBy(desc(events.eventDate));

	const venues = rows.flatMap((row) =>
		row.venueName ? [{ name: row.venueName, code: row.code }] : []
	);
	return { events: rows, venues };
};

function readVenueName(form: FormData) {
	const value = form.get('venueName');
	return typeof value === 'string' && value.trim().length <= 80 ? value.trim() : '';
}

export const actions = {
	makeVenue: async ({ request, locals }) => {
		const form = await request.formData();
		const code = String(form.get('code'));
		const venueName = readVenueName(form);
		if (!venueName || !CODE_REGEX.test(code))
			return fail(400, { error: 'Enter a venue name up to 80 characters.' });
		const [updated] = await locals.db
			.update(events)
			.set({ venueCode: code, venueName })
			.where(and(eq(events.code, code), isNull(events.venueCode)))
			.returning({ code: events.code });
		if (!updated) return fail(409, { error: 'This event is no longer available for a new venue.' });
		return { success: true };
	},
	create: async ({ request, locals }) => {
		const formData = await request.formData();
		const name = (formData.get('name') as string)?.trim();
		const eventDate = formData.get('eventDate') as string;

		if (!name) {
			return fail(400, { error: 'Name is required' });
		}

		const code = randomid();

		const venue = String(formData.get('venue') ?? '');
		const venueName = venue === 'new' ? readVenueName(formData) : null;
		if (venue === 'new' && !venueName)
			return fail(400, { error: 'Enter a venue name up to 80 characters.' });
		if (venue && venue !== 'new') {
			const [owner] = await locals.db
				.select({ name: events.venueName })
				.from(events)
				.where(eq(events.code, venue));
			if (!owner?.name) return fail(400, { error: 'Choose an existing venue.' });
		}

		await locals.db.insert(events).values({
			venueName,
			venueCode: venueName ? code : venue || null,
			code,
			name,
			hideExplicit: formData.has('hideExplicit'),
			requestsOpen: formData.get('pauseRequests') !== 'on',
			eventDate: eventDate || new Date().toISOString().slice(0, 10),
		});

		return { success: true, code };
	},

	updateStatus: async ({ request, locals }) => {
		const formData = await request.formData();
		const code = formData.get('code') as string;
		const status = formData.get('status') as string;

		if (!code || !status || !isEventStatus(status)) {
			return fail(400, { error: 'Missing fields' });
		}

		// The partial unique index also guards simultaneous activations.
		const result = await locals.db.run(
			sql`UPDATE OR IGNORE events SET status = ${status} WHERE code = ${code}`
		);
		if (!result.meta.changes)
			return fail(409, {
				error: 'Finish the active event at this venue before activating another.',
			});

		return { success: true };
	},
} satisfies Actions;
