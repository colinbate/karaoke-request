import assert from 'node:assert/strict';
import { test } from 'node:test';
import { youtubeVideo } from '../src/lib/youtube.ts';

const id = 'aB3d_fgH-90';
const url = `https://www.youtube.com/watch?v=${id}`;

test('normalizes video links and drops tracking and playlist parameters', () => {
	for (const link of [
		url,
		`https://youtu.be/${id}?si=abc`,
		`https://music.youtube.com/watch?v=${id}&list=abc`,
		`https://m.youtube.com/shorts/${id}`,
		`https://www.youtube-nocookie.com/embed/${id}`,
	]) {
		assert.deepEqual(youtubeVideo(link), { url, id, start: 0, end: 0 });
	}
});

test('keeps timestamps through saving and reloading', () => {
	const video = youtubeVideo(`https://youtu.be/${id}?t=1h2m3s&end=4000`);
	assert.deepEqual(video, { url: url + '&t=3723&end=4000', id, start: 3723, end: 4000 });
	assert.deepEqual(youtubeVideo(video.url), video);
	assert.equal(youtubeVideo(url + '&start=95')?.start, 95);
});

test('rejects unrelated sites, malformed IDs, and invalid time ranges', () => {
	for (const link of [
		'',
		'video',
		'https://youtube.com.evil.invalid/watch?v=' + id,
		'https://youtube.com@evil.invalid/watch?v=' + id,
		'https://youtu.be/short',
		url + '&t=-1',
		url + '&start=100&end=90',
		url + '&t=bad',
	]) {
		assert.equal(youtubeVideo(link), null);
	}
});
