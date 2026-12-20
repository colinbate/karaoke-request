import { S, type Song } from './types.ts';

export function explicitTracks(songs: Song[]): [string, string][] {
	return songs.filter((song) => song[S.EXPLICIT]).map((song) => [song[S.TITLE], song[S.ARTIST]]);
}

function normalize(value: string) {
	return value
		.normalize('NFKC')
		.toLowerCase()
		.replace(/[’']/g, '')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

// An artist-less list entry cannot distinguish an explicit track from a clean cover.
export function explicitLookup(tracks: [string, string][]) {
	const titles = new Map<string, Set<string>>();
	for (const [title, artist] of tracks) {
		const key = normalize(title);
		const artists = titles.get(key) ?? new Set();
		artists.add(normalize(artist));
		titles.set(key, artists);
	}
	return (title: string, artist?: string | null) => {
		const artists = titles.get(normalize(title));
		return !!artists && (!artist?.trim() || artists.has(normalize(artist)));
	};
}
