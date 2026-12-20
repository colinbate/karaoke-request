import { eq } from 'drizzle-orm';
import { events, eventSingers, requests, manualPerformances } from './db/schema';
import type { ORM } from './db';
import { singerKey } from '#lib/rotation.ts';
import { admissionClosed, slotKey } from '#lib/schedule.ts';

// Reserve a place for deferred singers. A second song never uses another
// singer slot. Host-entered requests remain an explicit override.
export async function checkAdmission(db: ORM, eventCode: string, name: string) {
	const [[event], songs, roster, manual] = await db.batch([
		db.select().from(events).where(eq(events.code, eventCode)),
		db
			.select({ id: requests.id, name: requests.name, status: requests.status })
			.from(requests)
			.where(eq(requests.eventCode, eventCode)),
		db
			.select({ name: eventSingers.name })
			.from(eventSingers)
			.where(eq(eventSingers.eventCode, eventCode)),
		db
			.selectDistinct({ name: manualPerformances.name })
			.from(manualPerformances)
			.where(eq(manualPerformances.eventCode, eventCode)),
	]);
	const key = singerKey(name);
	const existing = [
		...roster,
		...manual,
		...songs.filter((song) => song.status !== 'removed'),
	].some((row) => singerKey(row.name) === key);
	const active = new Set(songs.filter((song) => song.status === 'pending').map(slotKey)).size;
	return {
		allowed:
			event && (existing || !admissionClosed(active, event.rotationLimit, event.newcomerCutoff)),
		latest: existing ? null : songs.reduce((max, row) => Math.max(max, row.id), 0),
	};
}
