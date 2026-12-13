import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moveRequest, singerRotation } from '../src/lib/rotation.ts';

function request(id: number, name: string) {
	return { id, name, title: `Song ${id}`, updatedAt: `2026-12-13T20:0${id}:00.000Z` };
}

test('fewest performances first, then oldest last turn, including direct performances', () => {
	const roster = [{ name: 'New', regular: false }];
	const pending = [request(4, 'First'), request(6, 'Last')];
	const done = [request(3, 'Last'), request(2, 'Two'), request(1, 'First')];
	const manual = [{ id: 1, name: 'Two', sangAt: request(5, 'Two').updatedAt }];
	const result = singerRotation(roster, pending, done, manual);
	assert.deepEqual(
		result.map((s) => [s.name, s.count]),
		[
			['New', 0],
			['First', 1],
			['Last', 1],
			['Two', 2],
		]
	);
	assert.equal(result[3].lastManualId, 1);
	assert.equal(result[0].lastSang, null);
});

test('regulars, manual songs and multiple pending requests share one normalized singer', () => {
	const result = singerRotation(
		[{ name: 'Jo Smith', regular: true }],
		[request(7, ' JO   SMITH '), request(2, 'Jo Smith')],
		[request(1, 'jo smith')],
		[{ name: 'Jo Smith', id: 55, sangAt: request(3, 'Jo').updatedAt }]
	);
	assert.equal(result.length, 1);
	assert.equal(result[0].count, 2);
	assert.equal(result[0].regular, true);
	assert.equal(result[0].pendingCount, 2);
	assert.deepEqual(result[0].nextRequest, { id: 7, title: 'Song 7' });
});

test('undoing a completion recovers the previous last turn and puts the request back', () => {
	const turn = request(5, 'Singer');
	const manual = [{ id: 4, name: 'Singer', sangAt: request(2, 'Singer').updatedAt }];
	const [done] = singerRotation([], [], [turn], manual);
	const [undone] = singerRotation([], [turn], [], manual);
	assert.equal(done.count, 2);
	assert.equal(done.lastSang, turn.updatedAt);
	assert.equal(done.lastManualId, null);
	assert.equal(undone.lastSang, manual[0].sangAt);
	assert.equal(undone.count, 1);
	assert.equal(undone.pendingCount, 1);
});

test('queue moves work both ways, preserve all other relative positions and reject missing IDs', () => {
	const ids = [8, 3, 6, 4];
	assert.deepEqual(moveRequest(ids, 4, 8), [4, 8, 3, 6]);
	assert.deepEqual(moveRequest(ids, 8, 6), [3, 6, 8, 4]);
	assert.deepEqual(ids, [8, 3, 6, 4]);
	assert.equal(moveRequest(ids, 9, 3), null);
	assert.equal(moveRequest(ids, 8, 8), null);
});
