import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { requestUrl, resolveEvent } from '../src/lib/server/venue.ts';
import { events } from '../src/lib/server/db/schema.ts';
import { savedSongsKey } from '../src/lib/saved-songs.ts';

test('a printed event link and its bookmarks survive changes of event at a venue', async (t) => {
	const client = createClient({ url: ':memory:' });
	t.after(() => client.close());
	const db = drizzle(client);
	const current = async (code: string) => (await resolveEvent(db, code))?.code;
	const migrations = new URL('../migrations/', import.meta.url);
	for (const file of readdirSync(migrations)
		.filter((name) => name.endsWith('.sql'))
		.sort()) {
		if (file.startsWith('0013_')) {
			await client.execute(
				"INSERT INTO events(code,name,status) VALUES ('LIBRARY001','Christmas','complete')"
			);
		}
		await client.executeMultiple(readFileSync(new URL(file, migrations), 'utf8'));
	}
	const code = 'LIBRARY001';
	await client.execute(
		"UPDATE events SET venue_code=code, venue_name='Library' WHERE code='LIBRARY001'"
	);
	await db.insert(events).values([
		{
			code: 'LIBRARY002',
			venueCode: code,
			name: 'Spring',
			eventDate: '2027-04-01',
			requestsOpen: false,
		},
		{ code: 'LIBRARY003', venueCode: code, name: 'Summer', eventDate: '2027-06-01' },
		{ code: 'STANDALONE', name: 'Party', status: 'active', eventDate: '2027-04-01' },
		{ code: 'OTHERPLACE', name: 'Other', status: 'active', eventDate: '2027-04-01' },
	]);
	assert.equal(await current(code), code);
	const url = new URL('https://example.org/display/LIBRARY002');
	const rows = await db.select().from(events);
	for (const row of rows) {
		const publicCode = row.code.startsWith('LIBRARY') ? code : row.code;
		assert.equal(requestUrl(row, url), 'https://example.org/event/' + publicCode);
		assert.equal(savedSongsKey(row.venueCode ?? row.code), savedSongsKey(publicCode));
	}
	await client.execute("UPDATE events SET status='active' WHERE code='LIBRARY002'");
	assert.equal(await current(code), 'LIBRARY002');
	const conflict = await client.execute(
		"UPDATE OR IGNORE events SET status='active' WHERE code='LIBRARY003'"
	);
	assert.equal(conflict.rowsAffected, 0);
	await client.execute("UPDATE events SET status='complete' WHERE code='LIBRARY002'");
	assert.equal(await current(code), code);
	await client.execute("UPDATE events SET status='active' WHERE code='LIBRARY003'");
	assert.equal(await current(code), 'LIBRARY003');
	assert.equal(await current('LIBRARY002'), 'LIBRARY002');
	assert.equal(await current('STANDALONE'), 'STANDALONE');
});
