import { isExplicit } from '#lib/server/moderation.ts';
import { resolveEvent } from '#lib/server/venue.ts';
import { checkAdmission } from '#lib/server/admission.ts';
import type { Actions, PageServerLoad } from './$types';
import { error, fail } from '@sveltejs/kit';
import {
	eventFeaturedLists,
	eventRandomLists,
	events,
	randomListEntries,
	randomLists,
	requests,
} from '#lib/server/db/schema.ts';
import { eq, ne, or, and, desc, asc, sql } from 'drizzle-orm';
import { CODE_REGEX } from '#lib/types.ts';
import { guestSession, requestSession } from '#lib/server/guest-session.ts';
import { parseSongValue, songValue, type RandomPickerList } from '#lib/random-lists.ts';

type RandomRequestSource = {
	fromRandomList: 0 | 1;
	randomListTitle: string | null;
	randomListKind: 'song' | 'artist' | null;
};

const noRandomSource: RandomRequestSource = {
	fromRandomList: 0,
	randomListTitle: null,
	randomListKind: null,
};

function randomListKind(value: FormDataEntryValue | null): 'song' | 'artist' | null {
	if (value === 'song' || value === 'artist') {
		return value;
	}

	return null;
}

function randomListId(value: FormDataEntryValue | null) {
	if (typeof value !== 'string') {
		return null;
	}

	const id = Number(value);
	return Number.isInteger(id) && id > 0 ? id : null;
}

async function getRandomRequestSource(
	db: App.Locals['db'],
	eventCode: string,
	formData: FormData,
	title: string,
	artist: string
): Promise<RandomRequestSource> {
	const listId = randomListId(formData.get('randomListId'));
	const listKind = randomListKind(formData.get('randomListKind'));

	if (!listId || !listKind) {
		return noRandomSource;
	}

	const [list] = await db
		.select({
			id: randomLists.id,
			title: randomLists.title,
			kind: randomLists.kind,
		})
		.from(eventRandomLists)
		.innerJoin(randomLists, eq(randomLists.id, eventRandomLists.listId))
		.where(
			and(
				eq(eventRandomLists.eventCode, eventCode),
				eq(randomLists.id, listId),
				eq(randomLists.kind, listKind),
				eq(randomLists.adminOnly, false)
			)
		);

	if (!list) {
		return noRandomSource;
	}

	const rolledArtist = formData.get('randomRolledArtist');
	if (list.kind === 'artist' && rolledArtist !== artist) {
		return noRandomSource;
	}

	const [matchingEntry] = await db
		.select({ id: randomListEntries.id })
		.from(randomListEntries)
		.where(
			list.kind === 'song'
				? and(
						eq(randomListEntries.listId, list.id),
						eq(randomListEntries.title, title),
						eq(randomListEntries.artist, artist)
					)
				: and(eq(randomListEntries.listId, list.id), eq(randomListEntries.title, artist))
		);

	if (!matchingEntry) {
		return noRandomSource;
	}

	return {
		fromRandomList: 1,
		randomListTitle: list.title,
		randomListKind: list.kind,
	};
}

export const load: PageServerLoad = async ({ locals, cookies, params, url }) => {
	const linkCode = params.eventCode;
	if (linkCode === 'browse') {
		return {
			eventCode: linkCode,
			venueCode: null,
			hideExplicit: false,
			betweenEvents: false,
			isActive: true,
			eventName: 'Browse Song List',
			requestsOpen: false,
			requests: [],
			randomLists: [],
			featuredLists: [],
			readonly: true,
		};
	}
	if (!CODE_REGEX.test(linkCode)) {
		error(404, 'Event not found.');
	}
	const eventinfo = await resolveEvent(locals.db, linkCode);
	if (!eventinfo) {
		error(404, 'Event not found.');
	}

	const { code: eventCode, venueCode, venueName, status } = eventinfo;
	if (venueName && status !== 'active') {
		return {
			eventCode,
			venueCode,
			betweenEvents: true,
			hideExplicit: eventinfo.hideExplicit,
			isActive: false,
			eventName: venueName,
			requestsOpen: false,
			requests: [],
			randomLists: [],
			featuredLists: [],
			readonly: false,
		};
	}

	const sessionId = guestSession(cookies, url.searchParams.has('kiosk'));
	const [myrequests, featuredRows] = await locals.db.batch([
		locals.db
			.select()
			.from(requests)
			.where(
				and(
					sessionId ? eq(requests.sessionId, sessionId) : sql`0`,
					eq(requests.eventCode, eventCode),
					or(ne(requests.status, 'removed'), eq(requests.declined, true))
				)
			)
			.orderBy(desc(requests.createdAt)),
		locals.db
			.select({
				listId: eventFeaturedLists.listId,
				listTitle: sql<string>`${randomLists.title}`.as('listTitle'),
				id: randomListEntries.id,
				title: randomListEntries.title,
				artist: randomListEntries.artist,
			})
			.from(eventFeaturedLists)
			.innerJoin(randomLists, eq(randomLists.id, eventFeaturedLists.listId))
			.innerJoin(randomListEntries, eq(randomListEntries.listId, randomLists.id))
			.where(
				and(
					eq(eventFeaturedLists.eventCode, eventCode),
					eq(randomLists.kind, 'song'),
					eq(randomLists.adminOnly, false)
				)
			)
			.orderBy(
				asc(randomLists.title),
				asc(randomLists.id),
				asc(randomListEntries.sortOrder),
				asc(randomListEntries.id)
			),
	]);

	const featuredLists: {
		id: number;
		title: string;
		songs: { id: number; title: string; artist: string }[];
	}[] = [];
	for (const row of featuredRows) {
		if (!row.artist || (eventinfo.hideExplicit && isExplicit(row.title, row.artist))) continue;
		let list = featuredLists.at(-1);
		if (list?.id !== row.listId) {
			list = { id: row.listId, title: row.listTitle, songs: [] };
			featuredLists.push(list);
		}
		list.songs.push({ id: row.id, title: row.title, artist: row.artist });
	}

	const listRows = await locals.db
		.select({
			listId: randomLists.id,
			title: randomLists.title,
			note: randomLists.note,
			kind: randomLists.kind,
			entryId: randomListEntries.id,
			entryTitle: randomListEntries.title,
			entryArtist: randomListEntries.artist,
		})
		.from(eventRandomLists)
		.innerJoin(randomLists, eq(randomLists.id, eventRandomLists.listId))
		.innerJoin(randomListEntries, eq(randomListEntries.listId, randomLists.id))
		.where(and(eq(eventRandomLists.eventCode, eventCode), eq(randomLists.adminOnly, false)))
		.orderBy(asc(randomLists.title), asc(randomListEntries.sortOrder), asc(randomListEntries.id));

	const randomListsForEvent: RandomPickerList[] = [];
	for (const row of listRows) {
		if (
			eventinfo.hideExplicit &&
			row.kind === 'song' &&
			isExplicit(row.entryTitle, row.entryArtist)
		)
			continue;
		let list = randomListsForEvent.find((item) => item.id === row.listId);
		if (!list) {
			list = {
				id: row.listId,
				title: row.title,
				note: row.note,
				kind: row.kind,
				items: [],
			};
			randomListsForEvent.push(list);
		}

		list.items.push({
			label: row.entryTitle,
			value:
				row.kind === 'song' ? songValue(row.entryTitle, row.entryArtist ?? '') : row.entryTitle,
			detail: row.kind === 'song' ? (row.entryArtist ?? '') : undefined,
		});
	}

	return {
		eventCode,
		venueCode,
		betweenEvents: false,
		isActive: status === 'active',
		hideExplicit: eventinfo.hideExplicit,
		requestsOpen: eventinfo.requestsOpen,
		eventName: eventinfo.name,
		requests: myrequests,
		randomLists: randomListsForEvent,
		featuredLists,
		readonly: false,
	};
};

export const actions = {
	default: async ({ request, locals, cookies, params, url }) => {
		const linkCode = params.eventCode;
		if (!CODE_REGEX.test(linkCode)) {
			error(404, 'Event not found.');
		}
		const formData = await request.formData();
		const current = await resolveEvent(locals.db, linkCode);
		if (!current) error(404, 'Event not found.');
		const eventCode = current.code;
		// Never carry a request from a stale tab into a different night's queue.
		if ((formData.get('eventCode') ?? linkCode) !== eventCode)
			return fail(409, {
				error: 'The event has changed. Please check the current event and try again.',
			});
		const sessionId = requestSession(cookies, url.searchParams.has('kiosk'));
		const name = (formData.get('name') as string)?.trim();
		const song = (formData.get('song') as string)?.trim();
		const parsedSong = parseSongValue(song);

		if (!sessionId || !name || !parsedSong) {
			return fail(400, { error: 'Missing required fields' });
		}

		const [title, artist] = parsedSong;
		if (!title.trim() || !artist.trim()) {
			return fail(400, { error: 'Missing required fields' });
		}

		const explicit = isExplicit(title, artist);
		if (explicit && current.hideExplicit)
			return fail(403, { error: 'This song is unavailable at this event. Please choose another.' });

		const randomSource = await getRandomRequestSource(
			locals.db,
			eventCode,
			formData,
			title,
			artist
		);

		// A concurrent arrival can take the last place between the read and the insert.
		// Recheck the cap against the new queue before retrying the conditional write.
		for (let attempt = 0; attempt < 3; attempt++) {
			const admission = await checkAdmission(locals.db, eventCode, name);
			if (!admission.allowed)
				return fail(403, {
					error:
						'New singers are closed for now. Singers already in the rotation can still request songs.',
				});
			const result = await locals.db.$client
				.prepare(
					`
      INSERT INTO requests (
        session_id,
        name,
        title,
        artist,
        event_code,
        from_random_list,
        random_list_title,
        random_list_kind
      )
      SELECT ?, ?, ?, ?, e.code, ?, ?, ? FROM events e
      WHERE e.code = ? AND e.status = 'active' AND e.requests_open = 1 AND (e.hide_explicit = 0 OR ? = 0)
        AND (? IS NULL OR ? = (SELECT COALESCE(MAX(id),0) FROM requests WHERE event_code = e.code));
		`
				)
				.bind(
					sessionId,
					name,
					title,
					artist,
					randomSource.fromRandomList,
					randomSource.randomListTitle,
					randomSource.randomListKind,
					eventCode,
					Number(explicit),
					admission.latest,
					admission.latest
				)
				.run();

			if (result.meta.changes) return { success: true };
			if (admission.latest === null) break;
		}
		const [event] = await locals.db.select().from(events).where(eq(events.code, eventCode));
		if (event?.requestsOpen && event.status === 'active')
			return fail(422, { error: 'The queue changed. Please send your request again.' });
		return fail(409, { error: 'Your request wasn’t sent. This event isn’t accepting requests.' });
	},
} satisfies Actions;
