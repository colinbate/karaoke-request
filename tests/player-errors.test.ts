import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playerErrorMessage, retryResumeAt, shouldResume } from '../src/lib/youtube-player.ts';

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

test('failed resume backs up five seconds just once and respects the configured start', () => {
	assert.equal(retryResumeAt(5, 125, 0, false), 120);
	assert.equal(retryResumeAt(5, 125, 0, true), null);
	assert.equal(retryResumeAt(5, 3, 0, false), 0);
	assert.equal(retryResumeAt(5, 33, 30, false), 30);
	assert.equal(retryResumeAt(5, 0, 0, false), null);
	assert.equal(retryResumeAt(5, 30, 30, false), null);
	for (const code of [2, 100, 101, 150]) assert.equal(retryResumeAt(code, 125, 0, false), null);
});
