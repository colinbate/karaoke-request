export type SavedSong = { title: string; artist: string };

export function savedSongsKey(eventCode: string) {
	return `karaoke-saved-songs:${eventCode}`;
}

export function readSavedSongs(raw: string | null): SavedSong[] {
	if (!raw) return [];
	try {
		const value: unknown = JSON.parse(raw);
		if (!Array.isArray(value)) return [];
		return value.filter(
			(song) => song && typeof song.title === 'string' && typeof song.artist === 'string'
		);
	} catch {
		return [];
	}
}

export function toggleSong(songs: SavedSong[], title: string, artist: string) {
	const index = songs.findIndex((song) => song.title === title && song.artist === artist);
	return index === -1 ? [...songs, { title, artist }] : songs.filter((_, i) => i !== index);
}
