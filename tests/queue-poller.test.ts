import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import { createQueuePoller } from '../src/lib/queue-poller.ts';

function setup(t: TestContext, fetcher: typeof fetch) {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const requests = t.mock.method(globalThis, 'fetch', fetcher);
	const updates: unknown[] = [];
	const connection: boolean[] = [];
	let active = true;
	const poller = createQueuePoller({
		url: () => '/admin/test/queue',
		onData: (data) => updates.push(data),
		onStale: (stale) => connection.push(stale),
		isActive: () => active,
	});
	t.after(() => poller.stop());
	return {
		...poller,
		requests,
		updates,
		connection,
		setActive(value: boolean) {
			active = value;
		},
		async advance(ms: number) {
			t.mock.timers.tick(ms);
			await setImmediate();
		},
	};
}

test('keeps the last queue through a 500, recovers, and resumes five-second polling', async (t) => {
	let attempt = 0;
	const queue = setup(t, async () => {
		attempt++;
		return attempt === 2
			? new Response('Internal Server Error', { status: 500 })
			: Response.json({ pending: [attempt] });
	});
	await queue.advance(5000);
	assert.deepEqual(queue.updates, [{ pending: [1] }]);
	await queue.advance(5000);
	assert.deepEqual(queue.updates, [{ pending: [1] }]);
	assert.deepEqual(queue.connection, [false, true]);
	await queue.advance(9999);
	assert.equal(attempt, 2);
	await queue.advance(1);
	assert.deepEqual(queue.updates, [{ pending: [1] }, { pending: [3] }]);
	assert.deepEqual(queue.connection, [false, true, false]);
	await queue.advance(5000);
	assert.equal(attempt, 4);
});

test('backs off repeated failures to a maximum of 30 seconds', async (t) => {
	const queue = setup(t, async () => new Response(null, { status: 503 }));
	await queue.advance(5000);
	assert.equal(queue.requests.mock.callCount(), 1);
	for (const [delay, count] of [
		[10000, 2],
		[20000, 3],
		[30000, 4],
		[30000, 5],
	]) {
		await queue.advance(delay - 1);
		assert.equal(queue.requests.mock.callCount(), count - 1);
		await queue.advance(1);
		assert.equal(queue.requests.mock.callCount(), count);
	}
	assert.deepEqual(queue.updates, []);
});

for (const failure of ['network', 'invalid JSON', 'timeout']) {
	test(`recovers from a ${failure} failure`, async (t) => {
		const deadline = new AbortController();
		if (failure === 'timeout') {
			t.mock.method(AbortSignal, 'timeout', (ms: number) => {
				assert.equal(ms, 15000);
				return deadline.signal;
			});
		}
		let attempt = 0;
		const queue = setup(t, async (_url, options) => {
			if (++attempt > 1) return Response.json({ pending: ['recovered'] });
			if (failure === 'invalid JSON') return new Response('<html>Unavailable</html>');
			if (failure === 'timeout') {
				return new Promise((_resolve, reject) => {
					options?.signal?.addEventListener('abort', () => reject(options.signal?.reason));
				});
			}
			throw new TypeError('Failed to fetch');
		});
		await queue.advance(5000);
		if (failure === 'timeout') {
			deadline.abort(new DOMException('Timed out', 'TimeoutError'));
			await setImmediate();
		}
		assert.deepEqual(queue.updates, []);
		assert.deepEqual(queue.connection, [true]);
		// A user action or a returning connection can trigger immediate recovery.
		await queue.refresh();
		assert.deepEqual(queue.updates, [{ pending: ['recovered'] }]);
		assert.deepEqual(queue.connection, [true, false]);
	});
}

test('does not overlap slow polls and discards a superseded response after a write', async (t) => {
	const oldResponse = Promise.withResolvers<Response>();
	let attempt = 0;
	let oldSignal: AbortSignal | null | undefined;
	const queue = setup(t, async (_url, options) => {
		if (++attempt === 1) {
			oldSignal = options?.signal;
			return oldResponse.promise;
		}
		assert.equal(options?.cache, 'no-store');
		return Response.json({ pending: ['new'] });
	});
	await queue.advance(5000);
	await queue.advance(10000);
	assert.equal(attempt, 1);
	await queue.refresh();
	assert.equal(oldSignal?.aborted, true);
	oldResponse.resolve(Response.json({ pending: ['old'] }));
	await setImmediate();
	assert.deepEqual(queue.updates, [{ pending: ['new'] }]);
	assert.deepEqual(queue.connection, [false]);
	await queue.advance(5000);
	assert.equal(attempt, 3);
});

test('pauses hidden-page polling and allows an immediate refresh when visible', async (t) => {
	const queue = setup(t, async () => Response.json({ pending: [] }));
	queue.setActive(false);
	await queue.advance(30000);
	assert.equal(queue.requests.mock.callCount(), 0);
	queue.setActive(true);
	await queue.refresh();
	assert.equal(queue.requests.mock.callCount(), 1);
	await queue.advance(5000);
	assert.equal(queue.requests.mock.callCount(), 2);
});

test('aborts on unmount and ignores late results without scheduling more requests', async (t) => {
	const response = Promise.withResolvers<Response>();
	let signal: AbortSignal | null | undefined;
	const queue = setup(t, async (_url, options) => {
		signal = options?.signal;
		return response.promise;
	});
	await queue.advance(5000);
	queue.stop();
	assert.equal(signal?.aborted, true);
	response.resolve(Response.json({ pending: ['late'] }));
	await setImmediate();
	await queue.advance(60000);
	await queue.refresh();
	assert.equal(queue.requests.mock.callCount(), 1);
	assert.deepEqual(queue.updates, []);
	assert.deepEqual(queue.connection, []);
});
