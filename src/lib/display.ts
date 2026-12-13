export const DISPLAY_CHANNEL_NAME = 'karaoke-display';
export const DISPLAY_STATE_KEY = 'karaoke-display-state';

export type DisplayMode = 'idle' | 'promotion' | 'break';

export type DisplayUpNext = {
	requestId?: number;
	singer: string;
	title?: string;
	artist?: string;
	randomLabel?: string;
};

export type DisplaySongList = {
	listId: number;
	title: string;
	songs: {
		title: string;
		artist: string;
	}[];
};

export type DisplayState = {
	eventCode: string;
	mode: DisplayMode;
	intermissionRevision?: number;
	upNext: DisplayUpNext | null;
	songList: DisplaySongList | null;
	showRequestUrl: boolean;
	requestUrl: string;
	showQr: boolean;
	showLogo: boolean;
	topMessagesEnabled: boolean;
	topMessages: string[];
	pinnedMessage: string | null;
	updatedAt: number;
};

export type DisplayPatch = Partial<DisplayState>;

export type DisplayMessage =
	| { type: 'display:colors'; eventCode: string; colors: DisplayColors; at: number }
	| {
			type: 'display:patch';
			eventCode: string;
			patch: DisplayPatch;
			at: number;
	  }
	| {
			type: 'display:sync';
			eventCode: string;
			state: DisplayState;
			at: number;
	  }
	| {
			type: 'display:showQr';
			eventCode: string;
			durationMs: number;
			at: number;
	  };

// Full-screen slides temporarily cover the current playlist or edge layout.
export function toggleSlide(current: DisplayMode, slide: 'promotion' | 'break'): DisplayPatch {
	return { mode: current === slide ? 'idle' : slide };
}

export function displayStateKey(eventCode: string) {
	return `${DISPLAY_STATE_KEY}:${eventCode}`;
}

export function createDisplayState(eventCode: string, requestUrl: string): DisplayState {
	return {
		eventCode,
		mode: 'idle',
		upNext: null,
		songList: null,
		showRequestUrl: true,
		requestUrl,
		showQr: false,
		showLogo: false,
		topMessagesEnabled: false,
		topMessages: [],
		pinnedMessage: null,
		updatedAt: Date.now(),
	};
}

export function isDisplayState(value: unknown): value is DisplayState {
	if (!value || typeof value !== 'object') {
		return false;
	}

	const state = value as Record<string, unknown>;
	return (
		typeof state.eventCode === 'string' &&
		typeof state.mode === 'string' &&
		(state.upNext === null || typeof state.upNext === 'object') &&
		(state.songList === undefined ||
			state.songList === null ||
			typeof state.songList === 'object') &&
		typeof state.showRequestUrl === 'boolean' &&
		typeof state.showQr === 'boolean' &&
		(state.showLogo === undefined || typeof state.showLogo === 'boolean') &&
		typeof state.requestUrl === 'string' &&
		typeof state.topMessagesEnabled === 'boolean' &&
		Array.isArray(state.topMessages) &&
		(state.pinnedMessage === null || typeof state.pinnedMessage === 'string') &&
		typeof state.updatedAt === 'number'
	);
}

export function isDisplayMessage(value: unknown): value is DisplayMessage {
	if (!value || typeof value !== 'object') {
		return false;
	}

	const message = value as Record<string, unknown>;
	if (typeof message.eventCode !== 'string' || typeof message.at !== 'number') {
		return false;
	}

	if (message.type === 'display:colors') return isDisplayColors(message.colors);

	if (message.type === 'display:patch') {
		return !!message.patch && typeof message.patch === 'object';
	}

	if (message.type === 'display:sync') {
		return isDisplayState(message.state);
	}

	if (message.type === 'display:showQr') {
		return typeof message.durationMs === 'number';
	}

	return false;
}

export type DisplayColors = [string, string, string];
export const defaultDisplayColors: DisplayColors = ['#783cff', '#c8c800', '#ff7800'];

export function isDisplayColors(value: unknown): value is DisplayColors {
	return (
		Array.isArray(value) &&
		value.length === 3 &&
		value.every((color) => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color))
	);
}

export function displayBackground([left, right, bottom]: DisplayColors) {
	return `linear-gradient(115deg,rgba(255,255,255,0.04),transparent 34%),
		radial-gradient(circle at 18% 16%, ${left}3d, transparent 44%),
		radial-gradient(circle at 82% 28%, ${right}30, transparent 42%),
		radial-gradient(circle at 42% 95%, ${bottom}38, transparent 46%),
		#05050a`;
}
