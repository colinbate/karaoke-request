import { singerKey } from './rotation.ts';

type Song = {
	id: number;
	name: string;
	createdAt: string;
	updatedAt: string;
	counted?: boolean;
	queuePosition?: number | null;
	status: 'pending' | 'done' | 'removed';
};
type Action = {
	id: number;
	kind: 'move' | 'defer' | 'front' | 'next';
	requestId: number;
	targetId: number | null;
	createdAt: string;
};
type Turn = { id: number; name: string; sangAt: string; counted: boolean };

// Legacy manual positions were zero-based. Reserve -1 for a host's explicit
// "singing now" insertion, applied once at arrival before later moves.
export const FIRST_SLOT = -1;

// A slip without a singer reserves its own turn until the host assigns it.
export function slotKey(song: Pick<Song, 'id' | 'name'>) {
	return song.name ? 'singer:' + singerKey(song.name) : 'slip:' + song.id;
}

export function waitRange(ahead: number) {
	return ahead ? `${ahead * 4}–${ahead * 5} min` : 'Up next';
}

export function admissionClosed(
	active: number,
	limit: number | null,
	cutoff: string | null,
	now = Date.now()
) {
	return (
		(limit !== null && active * 4.5 >= limit) || (cutoff !== null && now >= Date.parse(cutoff))
	);
}

// Replay arrivals, turns and host decisions. Polling, reloads and undo all project
// the same ring without writing a new queue order on every guest submission.
export function schedule<T extends Song>(songs: T[], manual: Turn[], actions: Action[]) {
	const queues = new Map<string, T[]>();
	const byId = new Map(songs.map((song) => [song.id, slotKey(song)]));
	const held = new Map<string, string>();
	const known = new Set<string>();
	const played = new Set<string>();
	let ring: string[] = [];
	let next: string[] = [];
	let round = 1;
	let lastNew: string | undefined;

	function remove(key: string) {
		ring = ring.filter((k) => k !== key);
		next = next.filter((k) => k !== key);
	}
	function advance() {
		if (ring.length || (!played.size && !next.length)) return;
		round++;
		ring = next;
		next = [];
		played.clear();
		lastNew = undefined;
	}
	function arrive(song: T) {
		const key = slotKey(song);
		const queue = queues.get(key) ?? [];
		queues.set(key, queue);
		if (song.queuePosition === FIRST_SLOT) {
			remove(key);
			held.delete(key);
			known.add(key);
			queue.unshift(song);
			ring.unshift(key);
			return;
		}
		queue.push(song);
		if (queue.length > 1 || held.has(key)) return;
		const newcomer = !known.has(key);
		known.add(key);
		if (played.has(key)) next.push(key);
		else if (round === 1 || !newcomer) ring.push(key);
		else {
			// Space a run of walk-ins apart without reversing their arrival order.
			const order = [...ring, ...next];
			const previous = lastNew ? order.indexOf(lastNew) : -1;
			const at = Math.max(Math.ceil(order.length / 2), previous < 0 ? 0 : previous + 2);
			if (at <= ring.length) ring.splice(at, 0, key);
			else next.splice(at - ring.length, 0, key);
			lastNew = key;
		}
	}
	function finish(key: string, id?: number, removed = false) {
		const queue = queues.get(key);
		if (id !== undefined && queue) {
			const index = queue.findIndex((song) => song.id === id);
			if (index < 0) return;
			queue.splice(index, 1);
			if (removed && queue.length) return;
		}
		if (removed && held.delete(key)) return;
		if (held.has(key)) return;
		remove(key);
		if (!removed) {
			known.add(key);
			played.add(key);
			if (queue?.length) next.push(key);
		}
		advance();
	}
	function apply(action: Action) {
		const key = byId.get(action.requestId);
		if (!key || queues.get(key)?.[0]?.id !== action.requestId) return;
		if (action.kind === 'move') {
			const target = byId.get(action.targetId!);
			if (!target || queues.get(target)?.[0]?.id !== action.targetId) return;
			const order = [...ring, ...next];
			const from = order.indexOf(key);
			const to = order.indexOf(target);
			if (from < 0 || to < 0) return;
			order.splice(from, 1);
			order.splice(to, 0, key);
			next = order.slice(ring.length);
			ring = order.slice(0, ring.length);
		} else if (action.kind === 'defer') {
			remove(key);
			held.set(key, action.createdAt);
			advance();
		} else if (held.delete(key)) {
			if (action.kind === 'front') ring.unshift(key);
			else next.push(key);
			advance();
		}
	}

	const timeline: { time: string; priority: number; id: number; run: () => void }[] = [];
	for (const song of songs) {
		timeline.push({ time: song.createdAt, priority: 0, id: song.id, run: () => arrive(song) });
		if (song.status !== 'pending')
			timeline.push({
				time: song.updatedAt,
				priority: 2,
				id: song.id,
				run: () =>
					finish(slotKey(song), song.id, song.status === 'removed' || song.counted === false),
			});
	}
	for (const turn of manual)
		if (turn.counted)
			timeline.push({
				time: turn.sangAt,
				priority: 3,
				id: turn.id,
				run: () => finish('singer:' + singerKey(turn.name)),
			});
	for (const action of actions)
		timeline.push({ time: action.createdAt, priority: 1, id: action.id, run: () => apply(action) });
	timeline.sort((a, b) => a.time.localeCompare(b.time) || a.priority - b.priority || a.id - b.id);
	for (const event of timeline) event.run();

	const deferred = [...held].flatMap(([key, since]) => {
		const until = Date.parse(since) + 120000;
		return queues.get(key)!.map((song, i) => ({
			...song,
			head: i === 0,
			until: new Date(until).toISOString(),
			grace: Date.now() < until,
		}));
	});
	const pending: (T & { round: number; wait: string; head: boolean })[] = [];
	const currentRound = round;
	const active = ring.length + next.length;
	while (ring.length) {
		for (const key of ring) {
			const queue = queues.get(key)!;
			const song = queue.shift()!;
			pending.push({
				...song,
				round,
				wait: waitRange(pending.length),
				head: pending.length < active,
			});
			if (queue.length) next.push(key);
		}
		ring = next;
		next = [];
		round++;
	}
	return { pending, deferred, round: currentRound, active };
}
