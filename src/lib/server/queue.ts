import { singerRotation } from '$lib/rotation';
import type { ORM } from '$lib/server/db';
import {
	eventSingers,
	manualPerformances,
	eventFeaturedLists,
	eventRandomLists,
	events,
	randomListEntries,
	randomLists,
	requests,
} from '$lib/server/db/schema';
import { eq, and, desc, asc, sql } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import { CODE_REGEX } from '$lib/types';
import { songValue, type RandomPickerList } from '$lib/random-lists';

export async function getQueueData(db: ORM, eventCode: string, url: URL) {
	if (!CODE_REGEX.test(eventCode)) {
		error(404, 'Event not found.');
	}
	const [
		pending,
		done,
		roster,
		manual,
		eventinfo,
		lists,
		linkedLists,
		featuredLists,
		activeSongListEntries,
	] = await db.batch([
		db
			.select()
			.from(requests)
			.where(and(eq(requests.eventCode, eventCode), eq(requests.status, 'pending')))
			.orderBy(sql`${requests.queuePosition} NULLS LAST`, requests.createdAt, requests.id),
		db
			.select()
			.from(requests)
			.where(and(eq(requests.eventCode, eventCode), eq(requests.status, 'done')))
			.orderBy(desc(requests.updatedAt)),
		db.select().from(eventSingers).where(eq(eventSingers.eventCode, eventCode)),
		db
			.select()
			.from(manualPerformances)
			.where(eq(manualPerformances.eventCode, eventCode))
			.orderBy(manualPerformances.id),
		db.select().from(events).where(eq(events.code, eventCode)),
		db
			.select({
				id: randomLists.id,
				title: randomLists.title,
				note: randomLists.note,
				kind: randomLists.kind,
				adminOnly: randomLists.adminOnly,
				entryCount: sql<number>`COUNT(${randomListEntries.id})`.as('entryCount'),
			})
			.from(randomLists)
			.leftJoin(randomListEntries, eq(randomListEntries.listId, randomLists.id))
			.groupBy(
				randomLists.id,
				randomLists.title,
				randomLists.note,
				randomLists.kind,
				randomLists.adminOnly
			)
			.orderBy(asc(randomLists.title)),
		db.select().from(eventRandomLists).where(eq(eventRandomLists.eventCode, eventCode)),
		db.select().from(eventFeaturedLists).where(eq(eventFeaturedLists.eventCode, eventCode)),
		db
			.select({
				listId: randomLists.id,
				title: randomLists.title,
				note: randomLists.note,
				kind: randomLists.kind,
				entryTitle: sql<string>`${randomListEntries.title}`.as('entryTitle'),
				entryArtist: sql<string | null>`${randomListEntries.artist}`.as('entryArtist'),
			})
			.from(eventRandomLists)
			.innerJoin(randomLists, eq(randomLists.id, eventRandomLists.listId))
			.innerJoin(randomListEntries, eq(randomListEntries.listId, randomLists.id))
			.where(and(eq(eventRandomLists.eventCode, eventCode), eq(randomLists.kind, 'song')))
			.orderBy(asc(randomLists.title), asc(randomListEntries.sortOrder), asc(randomListEntries.id)),
	]);
	if (!eventinfo || !eventinfo[0]) {
		error(404, 'Event not found.');
	}

	const featuredIds = new Set(featuredLists.map((link) => link.listId));
	const linkedListIds = new Set(linkedLists.map((link) => link.listId));
	const adminSongLists: RandomPickerList[] = [];
	for (const row of activeSongListEntries) {
		let list = adminSongLists.find((item) => item.id === row.listId);
		if (!list) {
			list = {
				id: row.listId,
				title: row.title,
				note: row.note,
				kind: row.kind,
				items: [],
			};
			adminSongLists.push(list);
		}

		list.items.push({
			label: row.entryTitle,
			value: songValue(row.entryTitle, row.entryArtist ?? ''),
			detail: row.entryArtist ?? undefined,
		});
	}

	return {
		pending,
		done,
		singers: singerRotation(roster, pending, done, manual),
		eventinfo: eventinfo[0],
		requestUrl: new URL(`/event/${eventCode}`, url).toString(),
		randomLists: lists.map((list) => ({
			...list,
			active: linkedListIds.has(list.id),
			featured: featuredIds.has(list.id),
		})),
		adminSongLists,
	};
}
