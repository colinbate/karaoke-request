import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	defaultDisplayColors,
	displayBackground,
	isDisplayColors,
	isDisplayMessage,
} from '../src/lib/display.ts';

test('display colors require three full hex values in settings and live updates', () => {
	const message = { type: 'display:colors', at: 123, eventCode: 'AAAAAAAAAA' };
	assert.ok(isDisplayMessage({ ...message, colors: defaultDisplayColors }));
	for (const colors of [
		null,
		[],
		['#ffffff', '#ffffff'],
		['#ffffff', '#ffffff', 'red'],
		[...defaultDisplayColors, '#000000'],
	]) {
		assert.equal(isDisplayColors(colors), false);
		assert.equal(isDisplayMessage({ ...message, colors }), false);
	}
});

test('custom highlights preserve positions, opacity and dark base', () => {
	const background = displayBackground(['#ff0000', '#00ff00', '#0000ff']);
	assert.match(background, /18% 16%, #ff00003d/);
	assert.match(background, /82% 28%, #00ff0030/);
	assert.match(background, /42% 95%, #0000ff38/);
	assert.ok(background.endsWith('#05050a'));
});
