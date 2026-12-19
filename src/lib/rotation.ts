type RequestSong = {
	id: number;
	name: string;
	title: string;
	updatedAt: string;
	counted?: boolean;
};
type RosterEntry = { name: string; regular: boolean; extraCount?: number };
type ManualTurn = { id: number; name: string; sangAt: string; counted?: boolean };
type Singer = {
	name: string;
	regular: boolean;
	count: number;
	lastSang: string | null;
	pendingCount: number;
	nextRequest: { id: number; title: string } | null;
	lastManualId: number | null;
};

export function singerKey(name: string) {
	return name.trim().replace(/\s+/g, ' ').normalize().toLowerCase();
}

// Completed requests are their own performance records. Undo removes that credit
// and exposes the previous last-sung time without maintaining a second counter.
export function singerRotation(
	roster: RosterEntry[],
	pending: RequestSong[],
	done: RequestSong[],
	manual: ManualTurn[]
) {
	const singers = new Map<string, Singer>();
	function get(name: string) {
		const key = singerKey(name);
		let singer = singers.get(key);
		if (!singer) {
			singer = {
				name: name.trim(),
				regular: false,
				count: 0,
				lastSang: null,
				pendingCount: 0,
				nextRequest: null,
				lastManualId: null,
			};
			singers.set(key, singer);
		}
		return singer;
	}
	function credit(name: string, time: string, manualId: number | null) {
		const singer = get(name);
		singer.count++;
		if (!singer.lastSang || Date.parse(time) >= Date.parse(singer.lastSang)) {
			singer.lastSang = time;
			singer.lastManualId = manualId;
		}
	}
	for (const row of roster) {
		const singer = get(row.name);
		singer.regular = row.regular;
		singer.count = row.extraCount ?? 0;
	}
	for (const request of pending) {
		const singer = get(request.name);
		singer.pendingCount++;
		singer.nextRequest ??= { id: request.id, title: request.title || 'Song not listed' };
	}
	for (const request of done)
		if (request.counted !== false) credit(request.name, request.updatedAt, null);
	for (const row of manual) if (row.counted !== false) credit(row.name, row.sangAt, row.id);
	return [...singers.values()].sort(
		(a, b) =>
			a.count - b.count ||
			(a.lastSang && b.lastSang ? Date.parse(a.lastSang) - Date.parse(b.lastSang) : 0) ||
			a.name.localeCompare(b.name)
	);
}

export function moveRequest(ids: number[], id: number, target: number) {
	const from = ids.indexOf(id);
	const to = ids.indexOf(target);
	if (from < 0 || to < 0 || from === to) return null;
	const result = ids.slice();
	result.splice(from, 1);
	result.splice(to, 0, id);
	return result;
}

// Match the same spelling variants as the rotation, including Unicode and repeated spaces.
export function planSingerEdit(
	roster: RosterEntry[],
	entries: { name: string }[],
	source: string,
	destination: string,
	op: 'rename' | 'merge'
) {
	const from = singerKey(source);
	const to = singerKey(destination);
	const names = new Set([...roster, ...entries].map((row) => row.name));
	const keys = new Set([...names].map(singerKey));
	if (!from || !to || !keys.has(from)) return { error: 'Choose a current singer and a name.' };
	if (op === 'merge' && (from === to || !keys.has(to)))
		return { error: 'Choose another singer in the rotation.' };
	if (op === 'rename' && from !== to && keys.has(to))
		return { error: 'That singer already exists. Use Merge to combine them.' };
	const matches = (name: string) => [from, to].includes(singerKey(name));
	return {
		from,
		to,
		name: destination.trim(),
		aliases: [...names].filter(matches),
		extraCount: roster.reduce(
			(total, row) => total + (matches(row.name) ? (row.extraCount ?? 0) : 0),
			0
		),
		regular: roster.some((row) => row.regular && matches(row.name)),
	};
}

// Keep completed songs in history. Discount the newest turns first, then restore
// discounted turns before adding credit for songs without a recorded time.
export function planCountChange(
	name: string,
	desired: number,
	extra: number,
	done: Pick<RequestSong, 'id' | 'name' | 'updatedAt' | 'counted'>[],
	manual: ManualTurn[]
) {
	const key = singerKey(name);
	const turns = [
		...done.map((row) => ({ ...row, time: row.updatedAt, manual: false })),
		...manual.map((row) => ({ ...row, time: row.sangAt, manual: true })),
	].filter((row) => singerKey(row.name) === key);
	const current = turns.filter((row) => row.counted !== false).length + extra;
	const restore = desired > current;
	const change = Math.abs(desired - current);
	const candidates = turns
		.filter((row) => (row.counted === false) === restore)
		.sort(
			(a, b) =>
				(restore ? 1 : -1) *
				(Date.parse(a.time) - Date.parse(b.time) ||
					Number(a.manual) - Number(b.manual) ||
					a.id - b.id)
		);
	const affected = candidates.slice(0, restore ? change : Math.max(0, change - extra));
	return {
		current,
		counted: restore,
		extraCount: restore ? extra + change - affected.length : Math.max(0, extra - change),
		requestIds: affected.filter((row) => !row.manual).map((row) => row.id),
		manualIds: affected.filter((row) => row.manual).map((row) => row.id),
	};
}
