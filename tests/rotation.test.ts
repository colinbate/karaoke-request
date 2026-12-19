import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	moveRequest,
	planCountChange,
	planSingerEdit,
	singerRotation,
} from '../src/lib/rotation.ts';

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

test('merging a regular into a request-only singer combines spellings and preserves turns', () => {
	const roster = [{ name: 'Jó Smith', regular: true }];
	const pending = [request(4, 'Joe'), request(3, ' JÓ  Smith ')];
	const done = [request(1, 'Jo\u0301 Smith'), request(2, 'JOE')];
	const manual = [{ name: 'Jó Smith', id: 9, sangAt: request(5, '').updatedAt }];
	const edit = planSingerEdit(
		roster,
		[...pending, ...done, ...manual, { name: 'Joel' }],
		'Jó Smith',
		'Joe',
		'merge'
	);
	if ('error' in edit) assert.fail(edit.error);
	const { aliases, name } = edit;
	function apply<T extends { name: string }>(row: T) {
		return aliases.includes(row.name) ? { ...row, name } : row;
	}
	assert.equal(edit.aliases.includes('Joel'), false);
	const result = singerRotation([edit], pending.map(apply), done.map(apply), manual.map(apply));
	assert.equal(result.length, 1);
	assert.deepEqual(result[0], {
		name: 'Joe',
		regular: true,
		count: 3,
		pendingCount: 2,
		lastManualId: 9,
		lastSang: manual[0].sangAt,
		nextRequest: { id: 4, title: 'Song 4' },
	});
});

test('renames allow capitalization changes but require an explicit merge for collisions', () => {
	const entries = [{ name: 'AJ' }, { name: 'Pat' }];
	assert.equal(planSingerEdit([], entries, 'AJ', ' Aj ', 'rename').name, 'Aj');
	assert.equal(planSingerEdit([], entries, 'AJ', 'Alex', 'rename').to, 'alex');
	assert.ok(planSingerEdit([], entries, 'AJ', 'pat', 'rename').error);
	assert.ok(planSingerEdit([], entries, 'AJ', '  ', 'rename').error);
	assert.ok(planSingerEdit([], entries, 'AJ', 'aj', 'merge').error);
	assert.ok(planSingerEdit([], entries, 'AJ', 'Missing', 'merge').error);
	assert.ok(planSingerEdit([], entries, 'Missing', 'Pat', 'merge').error);
});

test('lowering the count discounts the newest turns across both sources and ignores other singers', () => {
	const done = [request(1, 'Jo'), request(3, 'JO'), request(4, 'Joe')];
	const manual = [{ name: ' Jo ', id: 5, sangAt: request(2, 'Jo').updatedAt }];
	const plan = planCountChange('Jo', 1, 1, done, manual);
	assert.deepEqual(plan, {
		current: 4,
		counted: false,
		extraCount: 0,
		requestIds: [3],
		manualIds: [5],
	});
	const corrected = singerRotation(
		[],
		[],
		done.map((row) => ({ ...row, counted: !plan.requestIds.includes(row.id) })),
		[{ ...manual[0], counted: false }]
	);
	assert.equal(corrected[0].name, 'Jo');
	assert.equal(corrected[0].lastSang, done[0].updatedAt);
	assert.equal(corrected[0].lastManualId, null);
	assert.equal(corrected[1].count, 1);
});

test('zeroed turns do not absorb new credit and can be restored before adding extra credit', () => {
	const roster = [{ name: 'Jo', regular: false }];
	const done = [{ ...request(1, 'Jo'), counted: false }];
	const [zero] = singerRotation(roster, [], done, []);
	assert.equal(zero.count, 0);
	assert.equal(zero.lastSang, null);
	assert.equal(singerRotation(roster, [], [...done, request(2, 'Jo')], [])[0].count, 1);
	assert.deepEqual(planCountChange('Jo', 3, 0, done, []), {
		current: 0,
		counted: true,
		extraCount: 2,
		requestIds: [1],
		manualIds: [],
	});
});

test('extra credit follows renames and sums on merge', () => {
	const roster = [
		{ name: 'Jo', regular: true, extraCount: 2 },
		{ name: 'Joe', regular: false, extraCount: 3 },
	];
	assert.equal(planSingerEdit(roster, [], 'Jo', 'JO', 'rename').extraCount, 2);
	assert.equal(planSingerEdit(roster, [], 'Jo', 'Joe', 'merge').extraCount, 5);
});
