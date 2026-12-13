import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDisplayState, toggleSlide, isDisplayState } from '../src/lib/display.ts';

test('toggling promotion restores edge settings and keeps live singer changes', () => {
	const initial = createDisplayState('LIBRARY123', 'https://example.org/event/LIBRARY123');
	initial.showLogo = true;
	initial.showRequestUrl = false;
	const promo = { ...initial, ...toggleSlide(initial.mode, 'promotion') };
	assert.equal(promo.mode, 'promotion');
	assert.equal(isDisplayState(JSON.parse(JSON.stringify(promo))), true);
	const upNext = { singer: 'Johnny', title: 'Silent Night' };
	const restored = { ...promo, upNext, ...toggleSlide(promo.mode, 'promotion') };
	assert.deepEqual(restored, { ...initial, upNext });
});

test('switching between slides preserves a playlist underneath', () => {
	const state = createDisplayState('LIBRARY123', 'https://example.org');
	state.songList = {
		listId: 3,
		title: 'Carols',
		songs: [{ title: 'Silent Night', artist: 'Choir' }],
	};
	const promotion = { ...state, ...toggleSlide(state.mode, 'promotion') };
	const intermission = { ...promotion, ...toggleSlide(promotion.mode, 'break') };
	assert.equal(intermission.mode, 'break');
	assert.deepEqual({ ...intermission, ...toggleSlide(intermission.mode, 'break') }, state);
});
