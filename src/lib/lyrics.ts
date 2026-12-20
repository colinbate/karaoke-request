export type Lyrics = { title: string; artist: string; text: string };

type Track = {
	trackName?: unknown;
	artistName?: unknown;
	instrumental?: unknown;
	plainLyrics?: unknown;
};

/** Search for a song on the web when the in-app lookups come up empty. */
export function lyricsSearchUrl(title: string, artist: string) {
	const query = [`"${title}"`, artist, 'lyrics'].filter(Boolean).join(' ');
	return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
}

async function search(params: Record<string, string>, fetcher: typeof fetch) {
	const response = await fetcher(`https://lrclib.net/api/search?${new URLSearchParams(params)}`, {
		signal: AbortSignal.timeout(10000),
	});
	if (!response.ok) throw new Error(`Lyrics lookup failed: ${response.status}`);
	const tracks: unknown = await response.json();
	if (!Array.isArray(tracks)) return undefined;
	return (tracks as Track[]).find(
		(track) =>
			track &&
			!track.instrumental &&
			typeof track.plainLyrics === 'string' &&
			track.plainLyrics.trim()
	);
}

/**
 * Look up plain lyrics on LRCLIB, a free crowd-sourced database.
 * Resolves to null when it has no usable match. Rejects when the service cannot be reached.
 */
export async function findLyrics(
	title: string,
	artist: string,
	fetcher: typeof fetch = fetch
): Promise<Lyrics | null> {
	let match = await search(
		artist ? { track_name: title, artist_name: artist } : { track_name: title },
		fetcher
	);
	// Catalog artists such as "Beetlejuice (musical)" rarely match a credited performer,
	// so retry as a loose keyword search without the bracketed note.
	if (!match && artist) {
		const keywords = `${title} ${artist.replace(/\([^)]*\)/g, ' ')}`.replace(/\s+/g, ' ').trim();
		match = await search({ q: keywords }, fetcher);
	}
	if (!match) return null;
	return {
		title: typeof match.trackName === 'string' ? match.trackName : title,
		artist: typeof match.artistName === 'string' ? match.artistName : artist,
		text: (match.plainLyrics as string).trim(),
	};
}
