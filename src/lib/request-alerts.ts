type Arrival = { id: number; sessionId: string };
type Snapshot = { pending: Arrival[]; deferred: Arrival[]; done: Arrival[] };

// Compare server snapshots so a reorder, a return from deferral or an undo
// never looks like a new guest submission on the host's screen.
export function guestArrivals(
	before: Snapshot,
	after: Snapshot,
	unread: number[],
	eventCode: string
) {
	const known = new Set(
		[...before.pending, ...before.deferred, ...before.done].map((row) => row.id)
	);
	const retained = new Set(unread);
	return [...after.pending, ...after.deferred]
		.filter(
			(row) =>
				row.sessionId !== `admin:${eventCode}` && (!known.has(row.id) || retained.has(row.id))
		)
		.map((row) => row.id);
}
