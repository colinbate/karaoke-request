import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guestSession, requestSession } from '../src/lib/server/guest-session.ts';
import { SESSION_KEY } from '../src/lib/types.ts';

test('kiosk visitors never read or overwrite personal cookies, even across requests', () => {
	const cookies = {
		get: () => assert.fail('read personal session'),
		set: () => assert.fail('wrote personal session'),
	};
	assert.equal(guestSession(cookies, true), null);
	const first = requestSession(cookies, true);
	assert.ok(first);
	assert.notEqual(requestSession(cookies, true), first);
});

test('personal devices retain the same session before and after kiosk use', () => {
	const store = new Map<string, string>();
	const cookies = {
		get: (key: string) => store.get(key),
		set: (key: string, value: string) => {
			store.set(key, value);
		},
	};
	assert.equal(requestSession(cookies, false), undefined);
	const owner = guestSession(cookies, false);
	assert.ok(owner);
	assert.equal(store.get(SESSION_KEY), owner);
	assert.equal(guestSession(cookies, true), null);
	assert.notEqual(requestSession(cookies, true), owner);
	assert.equal(requestSession(cookies, false), owner);
	assert.equal(guestSession(cookies, false), owner);
});
