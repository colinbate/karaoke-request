import { isExplicit } from './moderation';
import { requestUrl } from '#lib/server/venue.ts';
import { schedule, admissionClosed } from '#lib/schedule.ts';
import { singerRotation, singerKey } from '#lib/rotation.ts';
import type { ORM } from '#lib/server/db/index.ts';
import {
	rotationActions,
	eventSingers,
	manualPerformances,
	eventFeaturedLists,
	eventRandomLists,
	events,
	randomListEntries,
	randomLists,
	requests,
} from '#lib/server/db/schema.ts';
import { eq, and, desc, asc, sql } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import { CODE_REGEX } from '#lib/types.ts';
import { songValue, type RandomPickerList } from '#lib/random-lists.ts';

function scheduleQueries(db: ORM, eventCode: string) {
	return [
		db
			.select()
			.from(requests)
			.where(eq(requests.eventCode, eventCode))
			.orderBy(desc(requests.updatedAt)),
		db.select().from(rotationActions).where(eq(rotationActions.eventCode, eventCode)),
		db
			.select()
			.from(manualPerformances)
			.where(eq(manualPerformances.eventCode, eventCode))
			.orderBy(manualPerformances.id),
	] as const;
}

export async function getSchedule(db: ORM, eventCode: string) {
	const [songs, actions, manual] = await db.batch([...scheduleQueries(db, eventCode)]);
	return {
		...schedule(songs, manual, actions),
		done: songs.filter((song) => song.status === 'done'),
	};
}

export async function getQueueData(db: ORM, eventCode: string, url: URL) {
	if (!CODE_REGEX.test(eventCode)) {
		error(404, 'Event not found.');
	}
	const [
		songs,
		actions,
		manual,
		roster,
		eventinfo,
		lists,
		linkedLists,
		featuredLists,
		activeSongListEntries,
	] = await db.batch([
		...scheduleQueries(db, eventCode),
		db.select().from(eventSingers).where(eq(eventSingers.eventCode, eventCode)),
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
		if (eventinfo[0].hideExplicit && isExplicit(row.entryTitle, row.entryArtist)) continue;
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

	const rotation = schedule(songs, manual, actions);
	const done = songs.filter((song) => song.status === 'done');
	const waiting = [...rotation.pending, ...rotation.deferred].filter((song) => song.name);
	const unassigned = rotation.pending.filter((song) => !song.name).length;
	const slots = new Map(
		rotation.pending.filter((song) => song.head).map((song, i) => [singerKey(song.name), i])
	);
	const personal = new Map<string, { id: number; title: string; wait: string }[]>();
	for (const song of waiting) {
		const key = singerKey(song.name);
		const queue = personal.get(key) ?? [];
		queue.push({
			id: song.id,
			title: song.title || 'Song not listed',
			wait: 'wait' in song ? song.wait : 'Deferred',
		});
		personal.set(key, queue);
	}
	const singers = singerRotation(roster, waiting, done, manual)
		.map((singer) => {
			const key = singerKey(singer.name);
			const slot = slots.get(key);
			return {
				...singer,
				slot,
				wait: slot === undefined ? null : rotation.pending[slot].wait,
				held: slot === undefined && personal.has(key),
				queue: personal.get(key) ?? [],
			};
		})
		.sort((a, b) => (a.slot ?? Infinity) - (b.slot ?? Infinity) || Number(b.held) - Number(a.held));

	return {
		...rotation,
		newcomersClosed: admissionClosed(
			personal.size + unassigned,
			eventinfo[0].rotationLimit,
			eventinfo[0].newcomerCutoff
		),
		done,
		singers,
		eventinfo: eventinfo[0],
		requestUrl: requestUrl(eventinfo[0], url),
		randomLists: lists.map((list) => ({
			...list,
			active: linkedListIds.has(list.id),
			featured: featuredIds.has(list.id),
		})),
		adminSongLists,
	};
}
