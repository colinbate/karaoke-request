import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playerErrorMessage, shouldResume } from '../src/lib/youtube-player.ts';

test('resumes a mid-song playback error once per 30 seconds', () => {
	assert.equal(shouldResume(5, true, 0, 60000), true);
	assert.equal(shouldResume(5, true, 50000, 60000), false);
	assert.equal(shouldResume(5, false, 0, 60000), false);
});

test('does not retry videos that can never play here', () => {
	for (const code of [2, 100, 101, 150]) assert.equal(shouldResume(code, true, 0, 60000), false);
});

test('names the YouTube error so failures can be told apart', () => {
	assert.match(playerErrorMessage(150), /doesn’t allow embedding/);
	assert.match(playerErrorMessage(5), /error 5/);
});
