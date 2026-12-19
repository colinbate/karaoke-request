import { singerKey, moveRequest, planCountChange, planSingerEdit } from '$lib/rotation';
import { youtubeVideo } from '$lib/youtube';
import { isDisplayColors } from '$lib/display';
import type { PageServerLoad, Actions } from './$types';
import {
	eventSingers,
	manualPerformances,
	eventFeaturedLists,
	randomLists,
	eventRandomLists,
	events,
	requests,
} from '$lib/server/db/schema';
import { eq, and, ne, sql } from 'drizzle-orm';
import { fail } from '@sveltejs/kit';
import { CODE_REGEX } from '$lib/types';
import { getQueueData } from '$lib/server/queue';

export const load: PageServerLoad = ({ locals, params, url }) =>
	getQueueData(locals.db, params.eventCode, url);

export const actions: Actions = {
	setRequestsOpen: async ({ request, locals, params }) => {
		const open = (await request.formData()).get('open');
		if (!CODE_REGEX.test(params.eventCode) || (open !== 'yes' && open !== 'no'))
			return fail(400, { error: 'Invalid request setting.' });
		const [saved] = await locals.db
			.update(events)
			.set({ requestsOpen: open === 'yes' })
			.where(eq(events.code, params.eventCode))
			.returning({ code: events.code });
		if (!saved) return fail(404, { error: 'Event not found.' });
		return { success: true };
	},

	saveMusic: async ({ request, locals, params }) => {
		const { eventCode } = params;
		const input = (await request.formData()).get('musicUrl');
		if (!CODE_REGEX.test(eventCode) || typeof input !== 'string')
			return fail(400, { error: 'Invalid event or video.' });
		const video = youtubeVideo(input.trim());
		if (input.trim() && !video)
			return fail(400, { error: 'Use a YouTube video link, optionally with a start time.' });
		const musicUrl = video?.url ?? null;
		const [saved] = await locals.db
			.update(events)
			.set({ musicUrl })
			.where(eq(events.code, eventCode))
			.returning({ code: events.code });
		if (!saved) return fail(404, { error: 'Event not found.' });
		return { success: true, musicUrl };
	},

	saveDisplayColors: async ({ request, locals, params }) => {
		const { eventCode } = params;
		const colors = (await request.formData()).getAll('color');
		if (!CODE_REGEX.test(eventCode) || !isDisplayColors(colors)) {
			return fail(400, { error: 'Choose three valid display colors.' });
		}
		const [saved] = await locals.db
			.update(events)
			.set({ displayColors: colors })
			.where(eq(events.code, eventCode))
			.returning({ code: events.code });
		if (!saved) return fail(404, { error: 'Event not found.' });
		return { success: true };
	},

	manualRequest: async ({ request, locals, params }) => {
		const eventCode = params.eventCode;
		const formData = await request.formData();
		const name = (formData.get('name') as string | null)?.trim();
		const title = (formData.get('title') as string | null)?.trim();
		const artist = (formData.get('artist') as string | null)?.trim();

		if (!CODE_REGEX.test(eventCode) || !name || !title || !artist) {
			return fail(400, { error: 'Missing required fields' });
		}

		const [eventinfo] = await locals.db.select().from(events).where(eq(events.code, eventCode));
		if (!eventinfo) {
			return fail(404, { error: 'Event not found' });
		}

		await locals.db.insert(requests).values({
			sessionId: `admin:${eventCode}`,
			name,
			title,
			artist,
			eventCode,
		});

		return { success: true };
	},

	singer: async ({ request, params, locals }) => {
		const { eventCode } = params;
		const form = await request.formData();
		const input = form.get('name');
		const op = form.get('op');
		if (
			!CODE_REGEX.test(eventCode) ||
			typeof input !== 'string' ||
			!input.trim() ||
			!['add', 'regular', 'unregular', 'sang'].includes(String(op))
		)
			return fail(400, { error: 'Choose a singer and action.' });
		const name = input.trim();
		const nameKey = singerKey(name);
		const db = locals.db;
		const insert = db
			.insert(eventSingers)
			.values({ eventCode, nameKey, name, regular: op === 'regular' });
		if (op === 'sang') {
			await db.batch([
				insert.onConflictDoNothing(),
				db.insert(manualPerformances).values({ eventCode, name }),
			]);
		} else if (op === 'add') {
			await insert.onConflictDoNothing();
		} else {
			await insert.onConflictDoUpdate({
				target: [eventSingers.eventCode, eventSingers.nameKey],
				set: { regular: op === 'regular' },
			});
		}
		return { success: true };
	},

	editSinger: async ({ request, params, locals }) => {
		const { eventCode } = params;
		const form = await request.formData();
		const source = form.get('name');
		const op = form.get('op');
		const destination = op === 'count' ? source : form.get('destination');
		if (
			!CODE_REGEX.test(eventCode) ||
			typeof source !== 'string' ||
			typeof destination !== 'string' ||
			(op !== 'rename' && op !== 'merge' && op !== 'count')
		)
			return fail(400, { error: 'Invalid singer change.' });

		const db = locals.db;
		const [roster, songs, manual] = await db.batch([
			db.select().from(eventSingers).where(eq(eventSingers.eventCode, eventCode)),
			db
				.select({
					id: requests.id,
					name: requests.name,
					status: requests.status,
					counted: requests.counted,
					updatedAt: requests.updatedAt,
				})
				.from(requests)
				.where(and(eq(requests.eventCode, eventCode), ne(requests.status, 'removed'))),
			db.select().from(manualPerformances).where(eq(manualPerformances.eventCode, eventCode)),
		]);
		const edit = planSingerEdit(
			roster,
			[...songs, ...manual],
			source,
			destination,
			op === 'count' ? 'rename' : op
		);
		if ('error' in edit) return fail(409, { error: edit.error });

		const { from, to, name, regular, extraCount } = edit;
		if (op === 'count') {
			const input = form.get('count');
			const desired = Number(input);
			if (typeof input !== 'string' || !/^\d+$/.test(input) || !Number.isSafeInteger(desired))
				return fail(400, { error: 'Enter a whole number of songs, zero or higher.' });
			const plan = planCountChange(
				name,
				desired,
				extraCount,
				songs.filter((song) => song.status === 'done'),
				manual
			);
			if (String(plan.current) !== form.get('previous'))
				return fail(409, { error: 'The count changed. Reopen the singer editor to try again.' });
			await db.batch([
				db
					.insert(eventSingers)
					.values({ eventCode, nameKey: from, name, extraCount: plan.extraCount })
					.onConflictDoUpdate({
						target: [eventSingers.eventCode, eventSingers.nameKey],
						set: { extraCount: plan.extraCount },
					}),
				db
					.update(requests)
					.set({ counted: plan.counted })
					.where(
						and(
							eq(requests.eventCode, eventCode),
							eq(requests.status, 'done'),
							sql`${requests.id} IN (SELECT value FROM json_each(${JSON.stringify(plan.requestIds)}))`
						)
					),
				db
					.update(manualPerformances)
					.set({ counted: plan.counted })
					.where(
						and(
							eq(manualPerformances.eventCode, eventCode),
							sql`${manualPerformances.id} IN (SELECT value FROM json_each(${JSON.stringify(plan.manualIds)}))`
						)
					),
			]);
			return { success: true };
		}

		// Only change names. In particular, updatedAt is the time a completed song was sung.
		const aliases = JSON.stringify(edit.aliases);
		await db.batch([
			db
				.update(requests)
				.set({ name })
				.where(
					and(
						eq(requests.eventCode, eventCode),
						sql`${requests.name} IN (SELECT value FROM json_each(${aliases}))`
					)
				),
			db
				.update(manualPerformances)
				.set({ name })
				.where(
					and(
						eq(manualPerformances.eventCode, eventCode),
						sql`${manualPerformances.name} IN (SELECT value FROM json_each(${aliases}))`
					)
				),
			db
				.delete(eventSingers)
				.where(and(eq(eventSingers.eventCode, eventCode), eq(eventSingers.nameKey, from))),
			db
				.insert(eventSingers)
				.values({ eventCode, nameKey: to, name, regular, extraCount })
				.onConflictDoUpdate({
					target: [eventSingers.eventCode, eventSingers.nameKey],
					set: { name, regular, extraCount },
				}),
		]);
		return { success: true };
	},

	undoPerformance: async ({ request, params, locals }) => {
		const id = Number((await request.formData()).get('id'));
		if (!CODE_REGEX.test(params.eventCode) || !Number.isSafeInteger(id) || id <= 0)
			return fail(400, { error: 'Invalid performance.' });
		await locals.db
			.delete(manualPerformances)
			.where(
				and(eq(manualPerformances.eventCode, params.eventCode), eq(manualPerformances.id, id))
			);
		return { success: true };
	},

	moveRequest: async ({ request, params, locals }) => {
		const { eventCode } = params;
		const form = await request.formData();
		const ids = String(form.get('order')).split(',').map(Number);
		const moved = moveRequest(ids, Number(form.get('id')), Number(form.get('target')));
		if (!CODE_REGEX.test(eventCode) || !moved || !ids.every(Number.isSafeInteger))
			return fail(400, { error: 'Invalid queue move.' });
		// Compare the visible order atomically. New requests appended during a drag stay at the end.
		const result = await locals.db.$client
			.prepare(
				`
				UPDATE requests AS r SET queue_position = positions.key
				FROM json_each(?) AS positions
				WHERE r.event_code = ? AND r.status = 'pending' AND r.id = positions.value
				  AND ? = (
				    SELECT json_group_array(id) FROM (
				      SELECT id FROM requests WHERE event_code = ? AND status = 'pending'
				      ORDER BY queue_position NULLS LAST, created_at, id LIMIT ?
				    )
				  )
				`
			)
			.bind(JSON.stringify(moved), eventCode, JSON.stringify(ids), eventCode, ids.length)
			.run();
		if (!result.meta.changes)
			return fail(409, { error: 'The queue changed. Please move the request again.' });
		return { success: true };
	},

	updateStatus: async ({ request, locals, params }) => {
		const formData = await request.formData();
		const id = Number(formData.get('id'));
		const status = formData.get('status');

		if (
			!CODE_REGEX.test(params.eventCode) ||
			!Number.isSafeInteger(id) ||
			id <= 0 ||
			(status !== 'done' && status !== 'pending' && status !== 'removed')
		)
			return fail(400, { error: 'Invalid request status.' });
		const updatedAt = new Date().toISOString();
		const [changed] = await locals.db
			.update(requests)
			.set({ status, updatedAt, counted: true })
			.where(
				and(
					eq(requests.eventCode, params.eventCode),
					eq(requests.id, id),
					eq(requests.status, status === 'pending' ? 'done' : 'pending')
				)
			)
			.returning({ id: requests.id });
		if (!changed) return fail(409, { error: 'That request has already changed. Check the queue.' });

		return { success: true };
	},

	setFeatured: async ({ request, locals, params }) => {
		const { eventCode } = params;
		const form = await request.formData();
		const listId = Number(form.get('listId'));
		const featured = form.get('featured');
		if (
			!CODE_REGEX.test(eventCode) ||
			!Number.isSafeInteger(listId) ||
			listId <= 0 ||
			(featured !== 'yes' && featured !== 'no')
		) {
			return fail(400, { error: 'Invalid playlist selection.' });
		}
		const db = locals.db;
		if (featured === 'yes') {
			const [list] = await db
				.select({ id: randomLists.id })
				.from(randomLists)
				.where(
					and(
						eq(randomLists.id, listId),
						eq(randomLists.kind, 'song'),
						eq(randomLists.adminOnly, false)
					)
				);
			if (!list) return fail(400, { error: 'Only public song lists can be featured.' });
			await db.insert(eventFeaturedLists).values({ eventCode, listId }).onConflictDoNothing();
		} else {
			await db
				.delete(eventFeaturedLists)
				.where(
					and(eq(eventFeaturedLists.eventCode, eventCode), eq(eventFeaturedLists.listId, listId))
				);
		}
		return { success: true };
	},

	linkList: async ({ request, locals, params }) => {
		const eventCode = params.eventCode;
		const formData = await request.formData();
		const listId = Number(formData.get('listId'));

		if (!CODE_REGEX.test(eventCode) || !listId) {
			return fail(400, { error: 'Invalid parameters' });
		}

		const [existing] = await locals.db
			.select()
			.from(eventRandomLists)
			.where(and(eq(eventRandomLists.eventCode, eventCode), eq(eventRandomLists.listId, listId)));

		if (!existing) {
			await locals.db.insert(eventRandomLists).values({ eventCode, listId });
		}

		return { success: true };
	},

	unlinkList: async ({ request, locals, params }) => {
		const eventCode = params.eventCode;
		const formData = await request.formData();
		const listId = Number(formData.get('listId'));

		if (!CODE_REGEX.test(eventCode) || !listId) {
			return fail(400, { error: 'Invalid parameters' });
		}

		await locals.db
			.delete(eventRandomLists)
			.where(and(eq(eventRandomLists.eventCode, eventCode), eq(eventRandomLists.listId, listId)));

		return { success: true };
	},
} satisfies Actions;
