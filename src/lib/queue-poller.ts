type QueuePollerOptions<T> = {
	url: () => string;
	onData: (data: T) => void;
	onStale: (stale: boolean) => void;
	isActive: () => boolean;
};

// A failed background read must never navigate away from the last working queue.
export function createQueuePoller<T>(options: QueuePollerOptions<T>) {
	let timer: ReturnType<typeof setTimeout>;
	let controller: AbortController | undefined;
	let stopped = false;
	let retryDelay = 5000;

	function schedule() {
		timer = setTimeout(() => {
			if (options.isActive()) {
				void refresh();
			} else {
				schedule();
			}
		}, retryDelay);
	}

	async function refresh() {
		if (stopped) return;
		clearTimeout(timer);
		// An explicit refresh after a write supersedes any older background read.
		controller?.abort();
		const request = new AbortController();
		controller = request;

		try {
			const response = await fetch(options.url(), {
				cache: 'no-store',
				signal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
			});
			if (!response.ok) throw new Error(`Queue refresh failed (${response.status})`);
			const data: T = await response.json();
			if (stopped || controller !== request) return;
			options.onData(data);
			options.onStale(false);
			retryDelay = 5000;
		} catch {
			if (stopped || controller !== request) return;
			options.onStale(true);
			retryDelay = Math.min(retryDelay * 2, 30000);
		} finally {
			if (!stopped && controller === request) {
				controller = undefined;
				schedule();
			}
		}
	}

	schedule();
	return {
		refresh,
		stop() {
			stopped = true;
			clearTimeout(timer);
			controller?.abort();
		},
	};
}
