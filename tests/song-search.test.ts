import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSongSearch } from '../src/lib/song-search.ts';
import type { Song } from '../src/lib/types.ts';

const song = (title: string, artist = 'Shania Twain', style = 'Country,Pop'): Song => [
	title,
	artist,
	2000,
	0,
	0,
	style,
];
const man = song('Man! I Feel Like a Woman!');
const still = song("You're Still The One");
const any = song('Any Man of Mine');
const other = song('Still the One', 'Orleans', 'Rock');
const catalog = [
	any,
	other,
	song('Forever and for Always'),
	song('From This Moment On'),
	song('That Don’t Impress Me Much'),
	song('The Woman in Me (Needs the Man in You)'),
	still,
	man,
];
const search = createSongSearch(catalog);

test('partial artist and title terms work in either order and require every term', () => {
	assert.equal(search('  TWAIN   man i fe ')[0], man);
	assert.equal(search('feel sha tw')[0], man);
	assert.deepEqual(search('still twain'), [still]);
	assert.deepEqual(search('orleans woman'), []);
});

test('rank before limiting host suggestions and preserve ties in catalog order', () => {
	assert.equal(search('twain you').slice(0, 6)[0], still);
	assert.equal(search('man twain')[0], man);
	assert.equal(search('still the one')[0], other);
	assert.deepEqual(
		search('shania twain'),
		catalog.filter((item) => item !== other)
	);
});

test('ignore accents, case and common punctuation without changing song metadata', () => {
	const track = song('Déjà Vu', 'Beyoncé & Jay-Z');
	assert.deepEqual(createSongSearch([track])('beyonce and jay z deja'), [track]);
	assert.deepEqual(search('twain you’re st'), [still]);
	assert.deepEqual(search('twain dont impr'), [catalog[4]]);
	assert.deepEqual(search('wain feel'), [man]);
});

test('only retry one typo in a longer word when no direct results match', () => {
	for (const typo of ['twian', 'twaain', 'twaim', 'shana']) {
		assert.deepEqual(search(typo + ' still'), [still]);
	}
	assert.deepEqual(search('twian stilx'), []);
	assert.deepEqual(search('twain mab'), []);
	const exact = song('Twian', 'Someone');
	assert.deepEqual(createSongSearch([still, exact])('twian'), [exact]);
});

test('style applies to browsing, normal results and typo fallback', () => {
	assert.equal(search('  '), catalog);
	assert.deepEqual(search('', 'Rock'), [other]);
	assert.deepEqual(search('still', 'Pop'), [still]);
	assert.deepEqual(search('twian still', 'Rock'), []);
});
