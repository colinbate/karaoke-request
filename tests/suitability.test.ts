import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessSong } from '../src/lib/server/suitability.ts';

const assessment = {
	audience: 'All ages',
	reason: 'A reflective song about saying goodbye.',
	mood: 'Somber',
	fit: 'A quieter moment between upbeat numbers.',
};

function binding(output: unknown) {
	return { run: async () => output } as Pick<Ai, 'run'>;
}

test('one binding call separates audience from mood and sends only song metadata', async () => {
	const calls: unknown[][] = [];
	const ai = {
		run: async (...args: unknown[]) => {
			calls.push(args);
			return { response: assessment };
		},
	} as Pick<Ai, 'run'>;
	const title = 'Bye "Now"';
	assert.deepEqual(await assessSong(ai, 'karaoke', title, 'Test', false), assessment);
	assert.equal(calls.length, 1);
	const [model, input, options] = calls[0];
	assert.match(String(model), /^@cf\//);
	const { messages } = input as { messages: { content: string }[] };
	assert.deepEqual(JSON.parse(messages[1].content), { title, artist: 'Test', explicit: false });
	assert.equal((options as AiOptions).gateway?.id, 'karaoke');
});

test('accept a serialized response and leave uncertain answers uncertain', async () => {
	const unsure = {
		...assessment,
		audience: 'Unsure',
		mood: 'Unsure',
		reason: 'Unknown version.',
		fit: 'Unknown.',
	};
	assert.deepEqual(
		await assessSong(binding({ response: JSON.stringify(unsure) }), 'default', 'Song', '', true),
		unsure
	);
});

test('reject malformed or incomplete AI responses without inventing a rating', async () => {
	for (const response of [
		'bad JSON',
		null,
		{},
		{ ...assessment, audience: 'fine' },
		{ ...assessment, mood: 'ok' },
		{ ...assessment, fit: ' ' },
	]) {
		await assert.rejects(assessSong(binding({ response }), 'default', 'Song', 'Artist', false));
	}
});
