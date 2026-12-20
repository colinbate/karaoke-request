export type RandomListKind = 'song' | 'artist';

export type RandomListItem = {
	label: string;
	value: string;
	detail?: string;
};

export type RandomPickerList = {
	id: number;
	title: string;
	note: string;
	kind: RandomListKind;
	items: RandomListItem[];
};

export function songValue(title: string, artist: string) {
	return JSON.stringify([title, artist]);
}

export function parseSongValue(value: string | undefined): [string, string] | null {
	try {
		const parsed: unknown = JSON.parse(value || '[]');
		if (
			Array.isArray(parsed) &&
			parsed.length === 2 &&
			typeof parsed[0] === 'string' &&
			typeof parsed[1] === 'string'
		) {
			return [parsed[0], parsed[1]];
		}
	} catch {
		return null;
	}

	return null;
}

export function randomListBadgeLabel(kind: RandomListKind, title: string) {
	return kind === 'song' ? `Random song: ${title}` : `Random artist: ${title}`;
}
