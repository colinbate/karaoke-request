import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSavedSongs, savedSongsKey, toggleSong } from '../src/lib/saved-songs.ts';

test('saved songs are specific to an event and keep insertion order after reload', () => {
	const first = toggleSong([], 'Silent Night', 'Choir');
	const both = toggleSong(first, 'Silent Night', 'Soloist');
	const store = new Map([[savedSongsKey('AAAAAAAAAA'), JSON.stringify(both)]]);
	assert.deepEqual(readSavedSongs(store.get(savedSongsKey('BBBBBBBBBB')) ?? null), []);
	const reloaded = readSavedSongs(store.get(savedSongsKey('AAAAAAAAAA')) ?? null);
	assert.deepEqual(reloaded, [
		{ title: 'Silent Night', artist: 'Choir' },
		{ title: 'Silent Night', artist: 'Soloist' },
	]);
	assert.deepEqual(toggleSong(reloaded, 'Silent Night', 'Soloist'), first);
	assert.deepEqual(toggleSong(first, 'Silent Night', 'Choir'), []);
});

test('invalid browser data does not break the song list', () => {
	for (const raw of [null, '{', 'null', '[null,{},{"artist":2,"title":"A"}]'])
		assert.deepEqual(readSavedSongs(raw), []);
});
