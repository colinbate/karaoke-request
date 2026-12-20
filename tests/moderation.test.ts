import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { explicitTracks, explicitLookup } from '../src/lib/moderation.ts';
import type { Song } from '../src/lib/types.ts';

test('use the explicit flag independently of duet status and distinguish covers', () => {
	const check = explicitLookup(
		explicitTracks([
			["Don't Stop!", 'The Band', 2000, 0, 1, 'Rock'],
			["Don't Stop!", 'Other Band', 2010, 1, 0, 'Pop'],
		])
	);
	assert.ok(check('  DON’T stop ', 'the BAND'));
	assert.ok(check("Don't Stop!", null));
	assert.ok(!check("Don't Stop!", 'Other Band'));
	assert.ok(!check("Don't Stop (clean)", 'The Band'));
});

test('the moderation index covers every flagged catalog track', () => {
	const songs: Song[] = JSON.parse(
		readFileSync(new URL('../static/songs.json', import.meta.url), 'utf8')
	);
	const check = explicitLookup(explicitTracks(songs));
	for (const [title, artist, , , explicit] of songs)
		assert.equal(check(title, artist), !!explicit, title + ' by ' + artist);
});
