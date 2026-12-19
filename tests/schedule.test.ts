import assert from 'node:assert/strict';
import { test } from 'node:test';
import { schedule, admissionClosed } from '../src/lib/schedule.ts';

const at = (n: number) => new Date(Date.UTC(2026, 11, 1, 18, n)).toISOString();
function song(id: number, name: string, done?: number) {
	return {
		id,
		name,
		createdAt: at(id),
		updatedAt: at(done ?? id),
		status: done ? ('done' as const) : ('pending' as const),
	};
}
function action(
	id: number,
	kind: 'defer' | 'front' | 'next' | 'move',
	requestId: number,
	targetId: number | null = null
) {
	return { id, kind, requestId, targetId, createdAt: at(id) };
}
const songs = [
	song(1, 'Jo & Pat'),
	song(2, ' jo  & PAT '),
	song(3, 'Alex'),
	song(4, 'Bea'),
	song(5, 'Alex'),
];
const ids = (rows: { id: number }[]) => rows.map((row) => row.id);

test('one slot per shared name, FIFO inside each queue and ranges for all future turns', () => {
	const { active, pending } = schedule([...songs].reverse(), [], []);
	assert.equal(active, 3);
	assert.deepEqual(ids(pending), [1, 3, 4, 2, 5]);
	assert.deepEqual(
		pending.map((row) => row.round),
		[1, 1, 1, 2, 2]
	);
	assert.deepEqual(
		pending.map((row) => row.head),
		[true, true, true, false, false]
	);
	assert.deepEqual(
		pending.map((row) => row.wait),
		['Up next', '4–5 min', '8–10 min', '12–15 min', '16–20 min']
	);
});

test('finishing rotates to the back, new arrivals join round one and empty queues drop out', () => {
	const after = [song(1, 'Jo & Pat', 6), ...songs.slice(1), song(7, 'New')];
	assert.deepEqual(ids(schedule(after, [], []).pending), [3, 4, 7, 2, 5]);
	const done = after.map((row) => (row.id === 3 ? song(3, 'Alex', 8) : row));
	assert.deepEqual(ids(schedule(done, [], []).pending), [4, 7, 2, 5]);
	assert.deepEqual(
		ids(schedule([song(1, 'A', 3), song(2, 'B'), song(4, 'A'), song(5, 'C')], [], []).pending),
		[2, 5, 4]
	);
});

test('later arrivals are interleaved without disturbing the order of returning singers', () => {
	const names = ['A', 'B', 'C', 'D', 'E', 'F'];
	const first = names.map((name, i) => song(i + 1, name, 20 + i));
	const second = names.map((name, i) => song(i + 10, name));
	const result = schedule(
		[...first, ...second, song(30, 'G'), song(31, 'H'), song(32, 'G')],
		[],
		[]
	);
	assert.equal(result.round, 2);
	assert.deepEqual(ids(result.pending), [10, 11, 12, 30, 13, 31, 14, 15, 32]);
});

test('defer reserves the entire personal queue and supports two distinct return positions', () => {
	const hold = action(6, 'defer', 1);
	const held = schedule(songs, [], [hold]);
	assert.deepEqual(ids(held.deferred), [1, 2]);
	assert.equal(held.deferred[0].until, at(8));
	assert.deepEqual(ids(held.pending), [3, 4, 5]);
	assert.deepEqual(
		ids(schedule(songs, [], [hold, action(7, 'front', 1)]).pending),
		[1, 3, 4, 2, 5]
	);
	const next = schedule(songs, [], [hold, action(7, 'next', 1)]);
	assert.deepEqual(ids(next.pending), [3, 4, 1, 5, 2]);
	assert.equal(next.pending[2].round, 2);
});

test('moves follow the singer, manual performances rotate without consuming songs and removal gives no turn', () => {
	const move = action(6, 'move', 1, 4);
	assert.deepEqual(ids(schedule(songs, [], [move]).pending), [3, 4, 1, 5, 2]);
	const manual = [{ id: 8, name: 'Alex', sangAt: at(8), counted: true }];
	assert.deepEqual(ids(schedule(songs, manual, []).pending), [1, 4, 3, 2, 5]);
	const removed = { ...songs[0], status: 'removed' as const, updatedAt: at(7) };
	assert.deepEqual(ids(schedule([removed, ...songs.slice(1)], [], []).pending), [2, 3, 4, 5]);
});

test('admission checks round length and local cutoff independently', () => {
	assert.equal(admissionClosed(19, 90, null), false);
	assert.equal(admissionClosed(20, 90, null), true);
	assert.equal(admissionClosed(40, null, null), false);
	assert.equal(admissionClosed(0, null, at(1), Date.parse(at(1))), true);
	assert.equal(admissionClosed(0, 90, at(1), Date.parse(at(0))), false);
});

test('a full night preserves every remaining slot as the host completes the projected order', () => {
	const names = ['Alex', 'Bee', 'Charlie', 'D & E', 'Fran', 'George', 'Henry', 'Ivy'];
	const requests = Array.from({ length: 96 }, (_, i) =>
		song(i + 1, names[(i * i + 3 * i + Math.floor(i / 5)) % names.length])
	);
	const history = [action(100, 'move', 2, 1), action(101, 'defer', 1), action(102, 'next', 1)];
	const initial = schedule(requests, [], history).pending;
	assert.equal(new Set(ids(initial)).size, requests.length);
	for (const name of names) {
		assert.deepEqual(
			ids(initial.filter((row) => row.name === name)),
			ids(requests.filter((row) => row.name === name))
		);
	}
	for (let i = 0; i < initial.length; i++) {
		const current = schedule(requests, [], history);
		assert.deepEqual(ids(current.pending), ids(initial.slice(i)));
		assert.equal(current.round, initial[i].round);
		assert.equal(current.pending[0].wait, 'Up next');
		const id = current.pending[0].id;
		requests[id - 1] = song(id, requests[id - 1].name, 110 + i);
	}
	assert.equal(schedule(requests, [], history).active, 0);
});

test('a new request during grace stays deferred even after the first song is removed', () => {
	const removed = { ...song(1, 'A'), status: 'removed' as const, updatedAt: at(5) };
	const requests = [removed, song(2, 'B'), song(4, 'A')];
	const hold = action(3, 'defer', 1);
	assert.deepEqual(ids(schedule(requests, [], [hold]).deferred), [4]);
	assert.deepEqual(ids(schedule(requests, [], [hold, action(6, 'front', 4)]).pending), [4, 2]);
});

test('unassigned songs have separate draggable slots until attributed to a singer', () => {
	const rows = [song(1, ''), song(2, ''), song(3, 'Jo')];
	const slips = schedule(rows, [], [action(4, 'move', 2, 1)]);
	assert.deepEqual(ids(slips.pending), [2, 1, 3]);
	assert.equal(slips.active, 3);
	const assigned = schedule([song(1, 'JO'), ...rows.slice(1)], [], []);
	assert.deepEqual(ids(assigned.pending), [1, 2, 3]);
	assert.equal(assigned.active, 2);
	assert.equal(assigned.pending[2].round, 2);
});

test('singing now can put a walk-up first without losing the singer’s older songs', () => {
	const late = { ...song(6, 'Alex'), queuePosition: -1 };
	assert.deepEqual(ids(schedule([...songs, late], [], []).pending), [6, 1, 4, 3, 2, 5]);
	const done = { ...song(6, 'Alex', 7), queuePosition: -1 };
	assert.deepEqual(ids(schedule([...songs, done], [], []).pending), [1, 4, 3, 2, 5]);
});
