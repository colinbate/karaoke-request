import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fadeVolume } from '../src/lib/youtube-player.ts';

test('fades to the listening volume and back to silence before stopping', (t) => {
	t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
	let volume = 0;
	const player = {
		setVolume(value: number) {
			volume = value;
		},
	};
	const completed: number[] = [];
	for (const target of [72, 0]) {
		const start = volume;
		fadeVolume(player, start, target, () => completed.push(volume));
		t.mock.timers.tick(750);
		assert.equal(volume, 36);
		t.mock.timers.tick(750);
		assert.equal(volume, target);
	}
	t.mock.timers.tick(3000);
	assert.deepEqual(completed, [72, 0]);
});

test('cancelling an in-progress fade prevents late volume and playback changes', (t) => {
	t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
	let volume = 100;
	const cancel = fadeVolume(
		{
			setVolume(value) {
				volume = value;
			},
		},
		100,
		0,
		() => assert.fail('cancelled fade completed')
	);
	t.mock.timers.tick(300);
	cancel();
	const last = volume;
	assert.ok(last > 0 && last < 100);
	t.mock.timers.tick(2000);
	assert.equal(volume, last);
});
