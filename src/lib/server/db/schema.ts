import {
	check,
	primaryKey,
	uniqueIndex,
	type AnySQLiteColumn,
	sqliteTable,
	text,
	integer,
} from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import type { DisplayColors } from '#lib/display.ts';
import type { EventStatus } from '#lib/statuses.ts';

export const events = sqliteTable(
	'events',
	{
		id: integer('id').primaryKey(),
		code: text('code').notNull().unique(),
		name: text('name').notNull(),
		venueCode: text('venue_code').references((): AnySQLiteColumn => events.code),
		venueName: text('venue_name'),
		showSuitability: integer('show_suitability', { mode: 'boolean' }).notNull().default(false),
		hideExplicit: integer('hide_explicit', { mode: 'boolean' }).notNull().default(false),
		requestsOpen: integer('requests_open', { mode: 'boolean' }).notNull().default(true),
		rotationLimit: integer('rotation_limit').default(90),
		newcomerCutoff: text('newcomer_cutoff'),
		musicUrl: text('music_url'),
		displayColors: text('display_colors', { mode: 'json' }).$type<DisplayColors>(),
		status: text('status').notNull().default('upcoming').$type<EventStatus>(),
		eventDate: text('event_date')
			.notNull()
			.default(sql`(date('now')`),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(strftime('%FT%H:%M:%fZ', 'now'))`),
	},
	(table) => [
		check('venue_owner', sql`${table.venueName} IS NULL OR ${table.venueCode} IS ${table.code}`),
		uniqueIndex('active_event_per_venue')
			.on(table.venueCode)
			.where(sql`${table.status} = 'active'`),
	]
);

export const eventSingers = sqliteTable(
	'event_singers',
	{
		eventCode: text('event_code')
			.notNull()
			.references(() => events.code, { onDelete: 'cascade' }),
		nameKey: text('name_key').notNull(),
		name: text('name').notNull(),
		extraCount: integer('extra_count').notNull().default(0),
		regular: integer('regular', { mode: 'boolean' }).notNull().default(false),
	},
	(table) => [primaryKey({ columns: [table.eventCode, table.nameKey] })]
);

export const manualPerformances = sqliteTable('manual_performances', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	eventCode: text('event_code')
		.notNull()
		.references(() => events.code, { onDelete: 'cascade' }),
	name: text('name').notNull(),
	counted: integer('counted', { mode: 'boolean' }).notNull().default(true),
	sangAt: text('sang_at')
		.notNull()
		.default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
});

export const requests = sqliteTable('requests', {
	id: integer('id').primaryKey(),
	counted: integer('counted', { mode: 'boolean' }).notNull().default(true),
	queuePosition: integer('queue_position'),
	declined: integer('declined', { mode: 'boolean' }).notNull().default(false),
	sessionId: text('session_id').notNull(),
	name: text('name').notNull(),
	title: text('title').notNull(),
	artist: text('artist').notNull(),
	status: text('status').notNull().default('pending').$type<'pending' | 'done' | 'removed'>(),
	fromRandomList: integer('from_random_list').notNull().default(0),
	randomListTitle: text('random_list_title'),
	randomListKind: text('random_list_kind').$type<'song' | 'artist'>(),
	eventCode: text('event_code')
		.notNull()
		.references(() => events.code),
	createdAt: text('created_at')
		.notNull()
		.default(sql`(strftime('%FT%H:%M:%fZ', 'now'))`),
	updatedAt: text('updated_at')
		.notNull()
		.default(sql`(strftime('%FT%H:%M:%fZ', 'now'))`),
});

export const rotationActions = sqliteTable('rotation_actions', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	eventCode: text('event_code')
		.notNull()
		.references(() => events.code, { onDelete: 'cascade' }),
	requestId: integer('request_id')
		.notNull()
		.references(() => requests.id, { onDelete: 'cascade' }),
	kind: text('kind').notNull().$type<'move' | 'defer' | 'front' | 'next'>(),
	targetId: integer('target_id'),
	createdAt: text('created_at')
		.notNull()
		.default(sql`(strftime('%FT%H:%M:%fZ', 'now'))`),
});

export const randomLists = sqliteTable('random_lists', {
	id: integer('id').primaryKey(),
	title: text('title').notNull(),
	note: text('note').notNull().default(''),
	kind: text('kind').notNull().$type<'song' | 'artist'>(),
	adminOnly: integer('admin_only', { mode: 'boolean' }).notNull().default(false),
	createdAt: text('created_at')
		.notNull()
		.default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
	updatedAt: text('updated_at')
		.notNull()
		.default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
});

export const randomListEntries = sqliteTable('random_list_entries', {
	id: integer('id').primaryKey(),
	listId: integer('list_id')
		.notNull()
		.references(() => randomLists.id, { onDelete: 'cascade' }),
	title: text('title').notNull(),
	artist: text('artist'),
	sortOrder: integer('sort_order').notNull().default(0),
	createdAt: text('created_at')
		.notNull()
		.default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
});

export const eventFeaturedLists = sqliteTable(
	'event_featured_lists',
	{
		eventCode: text('event_code')
			.notNull()
			.references(() => events.code, { onDelete: 'cascade' }),
		listId: integer('list_id')
			.notNull()
			.references(() => randomLists.id, { onDelete: 'cascade' }),
	},
	(table) => [primaryKey({ columns: [table.eventCode, table.listId] })]
);

export const eventRandomLists = sqliteTable('event_random_lists', {
	eventCode: text('event_code')
		.notNull()
		.references(() => events.code, { onDelete: 'cascade' }),
	listId: integer('list_id')
		.notNull()
		.references(() => randomLists.id, { onDelete: 'cascade' }),
	createdAt: text('created_at')
		.notNull()
		.default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
});

export type KaraokeEvent = typeof events.$inferSelect;
export type NewKaraokeEvent = typeof events.$inferInsert;
export type KaraokeRequest = typeof requests.$inferSelect;
export type NewKaraokeRequest = typeof requests.$inferInsert;
export type RandomList = typeof randomLists.$inferSelect;
export type NewRandomList = typeof randomLists.$inferInsert;
export type RandomListEntry = typeof randomListEntries.$inferSelect;
export type NewRandomListEntry = typeof randomListEntries.$inferInsert;
export type EventRandomList = typeof eventRandomLists.$inferSelect;
