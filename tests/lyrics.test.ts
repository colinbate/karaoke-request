import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findLyrics, lyricsSearchUrl } from '../src/lib/lyrics.ts';

function service(body: unknown, status = 200) {
	const urls: string[] = [];
	const fetcher = (async (url: string) => {
		urls.push(url);
		return new Response(JSON.stringify(body), { status });
	}) as typeof fetch;
	return { urls, fetcher };
}

test('returns the first match that has words and says which version it is', async () => {
	const { urls, fetcher } = service([
		{ trackName: 'Song (Karaoke)', artistName: 'Band', instrumental: true, plainLyrics: '' },
		{ trackName: 'Song', artistName: 'Band', plainLyrics: null },
		{ trackName: 'Song (Live)', artistName: 'The Band', plainLyrics: ' la la \n' },
	]);
	assert.deepEqual(await findLyrics('Song & Dance', 'Band', fetcher), {
		title: 'Song (Live)',
		artist: 'The Band',
		text: 'la la',
	});
	const url = new URL(urls[0]);
	assert.equal(url.searchParams.get('track_name'), 'Song & Dance');
	assert.equal(url.searchParams.get('artist_name'), 'Band');
});

test('a song without an artist still searches, and no match is not an error', async () => {
	const { urls, fetcher } = service([]);
	assert.equal(await findLyrics('Song', '', fetcher), null);
	assert.equal(urls.length, 1);
	assert.equal(new URL(urls[0]).searchParams.has('artist_name'), false);
	assert.equal(await findLyrics('Song', '', service({ message: 'odd' }).fetcher), null);
});

test('a catalog artist with a bracketed note falls back to a keyword search', async () => {
	const urls: string[] = [];
	const fetcher = (async (url: string) => {
		urls.push(url);
		const found = new URL(url).searchParams.has('q');
		return Response.json(
			found ? [{ trackName: 'Tune', artistName: 'Cast', plainLyrics: 'la' }] : []
		);
	}) as typeof fetch;
	assert.deepEqual(await findLyrics('Tune', 'Show (musical)', fetcher), {
		title: 'Tune',
		artist: 'Cast',
		text: 'la',
	});
	assert.equal(urls.length, 2);
	assert.equal(new URL(urls[1]).searchParams.get('q'), 'Tune Show');
});

test('an unreachable service is reported rather than shown as no lyrics', async () => {
	await assert.rejects(findLyrics('Song', 'Band', service({}, 503).fetcher));
});

test('the web search fallback quotes the title and survives awkward characters', () => {
	const query = new URL(lyricsSearchUrl('Rock & Roll?', 'AC/DC')).searchParams.get('q');
	assert.equal(query, '"Rock & Roll?" AC/DC lyrics');
	assert.equal(new URL(lyricsSearchUrl('Solo', '')).searchParams.get('q'), '"Solo" lyrics');
});
