import { assessSong } from '$lib/server/suitability';
import { isExplicit } from '$lib/server/moderation';
import { FIRST_SLOT } from '$lib/schedule';
import { singerKey, moveRequest, planCountChange, planSingerEdit } from '$lib/rotation';
import { youtubeVideo } from '$lib/youtube';
import { isDisplayColors } from '$lib/display';
import type { PageServerLoad, Actions } from './$types';
import {
	rotationActions,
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
import { getQueueData, getSchedule } from '$lib/server/queue';

export const load: PageServerLoad = ({ locals, params, url }) =>
	getQueueData(locals.db, params.eventCode, url);

export const actions: Actions = {
	assessSong: async ({ request, locals, params, platform }) => {
		const id = Number((await request.formData()).get('id'));
		if (!CODE_REGEX.test(params.eventCode) || !Number.isSafeInteger(id) || id <= 0)
			return fail(400, { error: 'Choose a queued song.' });
		const [song] = await locals.db
			.select({ title: requests.title, artist: requests.artist })
			.from(requests)
			.innerJoin(events, eq(requests.eventCode, events.code))
			.where(
				and(
					eq(requests.eventCode, params.eventCode),
					eq(requests.id, id),
					eq(requests.status, 'pending'),
					eq(events.showSuitability, true)
				)
			);
		if (!song?.title.trim())
			return fail(409, { error: 'This song is no longer queued or suitability checks are off.' });
		if (song.title.length > 300 || song.artist.length > 300)
			return fail(400, { error: 'The title or artist is too long to assess.' });
		if (import.meta.env?.DEV && process.env.KARAOKE_REMOTE_AI !== '1')
			return fail(503, {
				error:
					'Live AI is off in local development. To test it, start the dev server with KARAOKE_REMOTE_AI=1.',
			});
		const env = platform?.env;
		if (!env?.AI || !env.AI_GATEWAY_ID)
			return fail(503, { error: 'The Cloudflare AI binding or gateway is unavailable.' });
		try {
			const assessment = await assessSong(
				env.AI,
				env.AI_GATEWAY_ID,
				song.title,
				song.artist,
				isExplicit(song.title, song.artist)
			);
			return { assessment };
		} catch {
			return fail(502, {
				error: 'Could not get a reliable assessment. Try again or review the song yourself.',
			});
		}
	},

	setSuitability: async ({ request, locals, params }) => {
		const value = (await request.formData()).get('showSuitability');
		if (!CODE_REGEX.test(params.eventCode) || (value !== 'yes' && value !== 'no'))
			return fail(400, { error: 'Invalid suitability setting.' });
		const [updated] = await locals.db
			.update(events)
			.set({ showSuitability: value === 'yes' })
			.where(eq(events.code, params.eventCode))
			.returning({ code: events.code });
		if (!updated) return fail(404, { error: 'Event not found.' });
		return { success: true };
	},

	setExplicitFilter: async ({ request, locals, params }) => {
		const value = (await request.formData()).get('hideExplicit');
		if (!CODE_REGEX.test(params.eventCode) || (value !== 'yes' && value !== 'no'))
			return fail(400, { error: 'Invalid explicit filter.' });
		const [updated] = await locals.db
			.update(events)
			.set({ hideExplicit: value === 'yes' })
			.where(eq(events.code, params.eventCode))
			.returning({ code: events.code });
		if (!updated) return fail(404, { error: 'Event not found.' });
		return { success: true };
	},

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
		const field = (key: string) => {
			const value = formData.get(key);
			return typeof value === 'string' ? value.trim() : '';
		};
		const name = field('name');
		const title = field('title');
		const artist = field('artist');
		const sessionId = `admin:${eventCode}`;
		if (!CODE_REGEX.test(eventCode) || (!name && !title) || (!title && artist))
			return fail(400, { error: 'Enter a singer, a song title, or both.' });

		const [eventinfo] = await locals.db.select().from(events).where(eq(events.code, eventCode));
		if (!eventinfo) return fail(404, { error: 'Event not found' });
		if (title && eventinfo.hideExplicit && isExplicit(title, artist))
			return fail(400, {
				error: 'This title is marked explicit. Select a clean version or choose another song.',
			});

		if (formData.has('id')) {
			const id = Number(field('id'));
			const assign = field('missing') === 'singer';
			const completedTurn = !assign && field('originalStatus') === 'done';
			const complete = field('placement') === 'complete';
			if (
				!Number.isSafeInteger(id) ||
				id <= 0 ||
				(assign ? !name : !title) ||
				(complete && !assign)
			)
				return fail(400, { error: 'Fill in the missing detail.' });
			// Fill just the missing field. A stale dialog must not overwrite another
			// host's assignment, a rename, or a completed turn.
			const [saved] = await locals.db
				.update(requests)
				.set(
					assign
						? complete
							? { name, status: 'done', updatedAt: new Date().toISOString() }
							: { name }
						: { title, artist }
				)
				.where(
					and(
						eq(requests.eventCode, eventCode),
						eq(requests.sessionId, sessionId),
						eq(requests.id, id),
						eq(requests.status, completedTurn ? 'done' : 'pending'),
						eq(assign ? requests.name : requests.title, '')
					)
				)
				.returning({ id: requests.id });
			if (!saved) return fail(409, { error: 'This turn has changed. Check the running order.' });
			return { success: true, id };
		}

		const [added] = await locals.db
			.insert(requests)
			.values({
				sessionId,
				name,
				title,
				artist,
				eventCode,
				queuePosition: field('placement') === 'first' ? FIRST_SLOT : null,
			})
			.returning({ id: requests.id });
		return { success: true, id: added.id };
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

	rotationSettings: async ({ request, params, locals }) => {
		const form = await request.formData();
		const limit = form.get('limit');
		const cutoff = form.get('cutoff');
		if (
			!CODE_REGEX.test(params.eventCode) ||
			typeof limit !== 'string' ||
			(limit && (!Number.isSafeInteger(Number(limit)) || Number(limit) < 1)) ||
			typeof cutoff !== 'string' ||
			(cutoff && !Number.isFinite(Date.parse(cutoff)))
		)
			return fail(400, { error: 'Check the rotation limit and cutoff.' });
		await locals.db
			.update(events)
			.set({
				rotationLimit: limit ? Number(limit) : null,
				newcomerCutoff: cutoff ? new Date(cutoff).toISOString() : null,
			})
			.where(eq(events.code, params.eventCode));
		return { success: true };
	},

	rotationAction: async ({ request, params, locals }) => {
		const { eventCode } = params;
		const form = await request.formData();
		const id = Number(form.get('id'));
		const kind = form.get('kind');
		if (
			!CODE_REGEX.test(eventCode) ||
			!Number.isSafeInteger(id) ||
			id <= 0 ||
			(kind !== 'move' && kind !== 'defer' && kind !== 'front' && kind !== 'next')
		)
			return fail(400, { error: 'Invalid rotation change.' });
		const { pending, deferred } = await getSchedule(locals.db, eventCode);
		const heads = pending.filter((song) => song.head).map((song) => song.id);
		const targetId = kind === 'move' ? Number(form.get('target')) : null;
		const valid =
			kind === 'move'
				? heads.join(',') === form.get('order') && moveRequest(heads, id, targetId!)
				: kind === 'defer'
					? pending.some((song) => song.head && song.id === id && song.name)
					: deferred.some((song) => song.id === id && song.head);
		if (!valid)
			return fail(409, { error: 'The rotation changed. Check the latest order and try again.' });
		await locals.db.insert(rotationActions).values({ eventCode, requestId: id, kind, targetId });
		return { success: true };
	},

	updateStatus: async ({ request, locals, params }) => {
		const formData = await request.formData();
		const id = Number(formData.get('id'));
		const status = formData.get('status');
		const declining = status === 'removed' && formData.has('decline');

		if (
			!CODE_REGEX.test(params.eventCode) ||
			!Number.isSafeInteger(id) ||
			id <= 0 ||
			(status !== 'done' && status !== 'pending' && status !== 'removed')
		)
			return fail(400, { error: 'Invalid request status.' });
		if (status === 'done') {
			const { pending } = await getSchedule(locals.db, params.eventCode);
			if (!pending.some((song) => song.id === id && song.head && song.name))
				return fail(409, { error: 'Choose the first active song in this singer’s queue.' });
		}
		const updatedAt = new Date().toISOString();
		const [changed] = await locals.db
			.update(requests)
			.set({
				status,
				updatedAt,
				counted: true,
				declined: declining,
			})
			.where(
				and(
					eq(requests.eventCode, params.eventCode),
					eq(requests.id, id),
					declining
						? and(
								ne(requests.sessionId, `admin:${params.eventCode}`),
								sql`exists (select 1 from events where code = ${params.eventCode} and show_suitability = 1)`
							)
						: undefined,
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
