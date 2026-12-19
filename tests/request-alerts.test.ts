import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guestArrivals } from '../src/lib/request-alerts.ts';

const guest = (id: number) => ({ id, sessionId: 'guest' });
const initial = { pending: [guest(1)], deferred: [guest(2)], done: [guest(3)] };
test('guest alerts follow play order, ignore host additions, returns and undo', () => {
	const next = {
		pending: [guest(5), guest(3), guest(2), guest(1), { id: 6, sessionId: 'admin:SHOW' }, guest(4)],
		deferred: [guest(7)],
		done: [],
	};
	assert.deepEqual(guestArrivals(initial, next, [], 'SHOW'), [5, 4, 7]);
	assert.deepEqual(guestArrivals(next, next, [4, 7], 'SHOW'), [4, 7]);
	assert.deepEqual(guestArrivals(next, next, [], 'SHOW'), []);
	assert.deepEqual(guestArrivals(next, initial, [5, 4, 7], 'SHOW'), []);
});
