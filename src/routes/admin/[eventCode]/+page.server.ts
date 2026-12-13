import { youtubeVideo } from '$lib/youtube';
import { isDisplayColors } from '$lib/display';
import type { PageServerLoad, Actions } from './$types';
import {
	eventFeaturedLists,
	randomLists,
	eventRandomLists,
	events,
	requests,
} from '$lib/server/db/schema';
import { eq, and } from 'drizzle-orm';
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

	updateStatus: async ({ request, locals }) => {
		const formData = await request.formData();
		const id = Number(formData.get('id'));
		const status = formData.get('status');

		if (!id || (status !== 'done' && status !== 'pending')) return { error: 'Invalid parameters' };
		const updatedAt = new Date().toISOString();
		await locals.db.update(requests).set({ status, updatedAt }).where(eq(requests.id, id));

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
