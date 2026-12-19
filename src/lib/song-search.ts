import { S, type Song } from './types.ts';

function normalize(value: string) {
	return value
		.toLowerCase()
		.normalize('NFD')
		.replace(/\p{M}+/gu, '')
		.replace(/['’‘.]/g, '')
		.replace(/&/g, ' and ')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

// Allow a single insertion, deletion, substitution or adjacent transposition.
function oneEditApart(a: string, b: string) {
	if (Math.abs(a.length - b.length) > 1) return false;
	if (a.length > b.length) return oneEditApart(b, a);
	let i = 0;
	while (i < a.length && a[i] === b[i]) i++;
	if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
	return (
		a.slice(i + 1) === b.slice(i + 1) ||
		(a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
	);
}

export function createSongSearch(songs: Song[]) {
	const index = songs.map((song) => {
		const title = normalize(song[S.TITLE]);
		const artist = normalize(song[S.ARTIST]);
		return { song, title, artist, words: (title + ' ' + artist).split(' ') };
	});

	return function search(query: string, style = '') {
		const phrase = normalize(query);
		const inStyle = (song: Song) => !style || song[S.STYLES].includes(style);
		if (!phrase) {
			const symbols = query.trim();
			if (!symbols) return style ? songs.filter(inStyle) : songs;
			return songs.filter(
				(song) =>
					inStyle(song) && (song[S.TITLE].includes(symbols) || song[S.ARTIST].includes(symbols))
			);
		}

		const terms = phrase.split(' ');
		function rank({ title, artist, words }: (typeof index)[number], allowTypo: boolean) {
			if (title === phrase || artist === phrase) return 0;
			if (title.startsWith(phrase) || artist.startsWith(phrase)) return 1;
			if (title.includes(' ' + phrase) || artist.includes(' ' + phrase)) return 2;

			let score = 4;
			for (const term of terms) {
				if (words.includes(term)) continue;
				if (words.some((word) => word.startsWith(term))) score++;
				else if (term.length >= 3 && words.some((word) => word.includes(term))) score += 3;
				else if (allowTypo && term.length >= 5 && words.some((word) => oneEditApart(term, word))) {
					score += 5;
					allowTypo = false;
				} else return -1;
			}
			// Prefer a surname followed by the opening of a title (or the reverse).
			for (let i = phrase.indexOf(' '); i >= 0; i = phrase.indexOf(' ', i + 1)) {
				const first = phrase.slice(0, i);
				const second = phrase.slice(i + 1);
				if (
					(title.startsWith(second) && (' ' + artist).includes(' ' + first)) ||
					(title.startsWith(first) && (' ' + artist).includes(' ' + second))
				)
					return 3;
			}
			return score;
		}

		// Preserve catalog order within each rank. Only broaden to typos on a miss.
		function matches(allowTypo: boolean) {
			const results: { song: Song; score: number }[] = [];
			for (const entry of index) {
				if (!inStyle(entry.song)) continue;
				const score = rank(entry, allowTypo);
				if (score >= 0) results.push({ song: entry.song, score });
			}
			return results.sort((a, b) => a.score - b.score).map((result) => result.song);
		}

		const results = matches(false);
		return results.length || !terms.some((term) => term.length >= 5) ? results : matches(true);
	};
}
