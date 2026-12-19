export type MusicPlayer = {
	playVideo(): void;
	pauseVideo(): void;
	getVolume(): number;
	isMuted(): boolean;
	unMute(): void;
	setVolume(volume: number): void;
	getCurrentTime(): number;
	destroy(): void;
};

type PlayerAPI = {
	Player: new (
		element: HTMLElement,
		options: {
			videoId: string;
			width: string;
			height: string;
			playerVars: { origin: string; playsinline: number; start: number; end?: number };
			events: {
				onReady(): void;
				onStateChange(event: { data: number }): void;
				onError(event: { data: number }): void;
				onAutoplayBlocked(): void;
			};
		}
	) => MusicPlayer;
};

declare global {
	interface Window {
		YT?: PlayerAPI;
		onYouTubeIframeAPIReady?: () => void;
	}
}

let pending: Promise<PlayerAPI> | undefined;

// Only contact YouTube after the host requests playback.
export function loadPlayer(): Promise<PlayerAPI> {
	if (window.YT?.Player) return Promise.resolve(window.YT);
	if (pending) return pending;
	pending = new Promise<PlayerAPI>((resolve, reject) => {
		const script = document.createElement('script');
		const timeout = setTimeout(failed, 15000);
		function failed() {
			clearTimeout(timeout);
			script.remove();
			pending = undefined;
			reject(new Error('YouTube player unavailable'));
		}
		script.src = 'https://www.youtube.com/iframe_api';
		script.onerror = failed;
		window.onYouTubeIframeAPIReady = () => {
			clearTimeout(timeout);
			if (window.YT?.Player) resolve(window.YT);
			else failed();
		};
		document.head.appendChild(script);
	});
	return pending;
}

// YouTube's documented onError codes. 101 and 150 mean the owner blocks embedding;
// others (notably 5) can happen mid-song and are worth one resume.
export function playerErrorMessage(code: number) {
	if (code === 100) return 'This video is private or was removed.';
	if (code === 101 || code === 150) return 'This video’s owner doesn’t allow embedding.';
	if (code === 2) return 'YouTube rejected this link. Check it and try again.';
	return `YouTube stopped playback (error ${code}). Close and press Play to resume.`;
}

// Keep the saved position intact until playback succeeds or the host resets it.
export function retryResumeAt(code: number, position: number, start: number, retried: boolean) {
	if (code !== 5 || retried || position <= start) return null;
	return Math.max(start, position - 5);
}

export function shouldResume(code: number, started: boolean, lastResume: number, now: number) {
	return started && ![2, 100, 101, 150].includes(code) && now - lastResume > 30000;
}

// The iframe API replaces its target. Keep the Svelte-owned container intact.
export function playerTarget(container: HTMLDivElement) {
	return container.appendChild(document.createElement('div'));
}

// Use elapsed time so a slow or backgrounded tab doesn't stretch the transition.
export function fadeVolume(
	player: Pick<MusicPlayer, 'setVolume'>,
	from: number,
	to: number,
	done: () => void
) {
	const start = Date.now();
	const timer = setInterval(() => {
		const progress = Math.min(1, Math.max(0, (Date.now() - start) / 1500));
		const eased = (1 - Math.cos(Math.PI * progress)) / 2;
		player.setVolume(Math.round(from + (to - from) * eased));
		if (progress === 1) {
			clearInterval(timer);
			done();
		}
	}, 30);
	return () => clearInterval(timer);
}
