type RequestSong = { id: number; name: string; title: string; updatedAt: string };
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
	roster: { name: string; regular: boolean }[],
	pending: RequestSong[],
	done: RequestSong[],
	manual: { id: number; name: string; sangAt: string }[]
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
	for (const row of roster) get(row.name).regular = row.regular;
	for (const request of pending) {
		const singer = get(request.name);
		singer.pendingCount++;
		singer.nextRequest ??= { id: request.id, title: request.title };
	}
	for (const request of done) credit(request.name, request.updatedAt, null);
	for (const row of manual) credit(row.name, row.sangAt, row.id);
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
