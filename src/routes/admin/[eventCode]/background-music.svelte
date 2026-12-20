<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { onMount, tick } from 'svelte';

	import { Music, Pause, Play, Settings2, RotateCcw, Volume2, VolumeX, X } from '@lucide/svelte';

	import { youtubeVideo } from '#lib/youtube.ts';
	import {
		fadeVolume,
		playerErrorMessage,
		playerTarget,
		loadPlayer,
		shouldResume,
		retryResumeAt,
		type MusicPlayer,
	} from '#lib/youtube-player.ts';

	let {
		eventCode,
		musicUrl,
		onSaved,
	}: { eventCode: string; musicUrl: string | null; onSaved: (url: string | null) => void } =
		$props();
	const video = $derived(youtubeVideo(musicUrl ?? ''));
	const keyFor = (url: string | null) => `karaoke-music:${eventCode}:${url}`;
	const storageKey = $derived(keyFor(musicUrl));
	let settings: HTMLDialogElement;
	let input = $state('');
	let saving = $state(false);
	let error = $state('');
	let position = $state(0);
	let open = $state(false);
	let status = $state('');
	let container = $state<HTMLDivElement>();
	let player: MusicPlayer | undefined;
	let attempt = 0;
	let started = $state(false);
	let fadingOut = $state(false);
	let cancelFade: (() => void) | undefined;
	// The host's listening level is independent of each video's resume position
	// and of temporary volume changes during fades.
	const volumeKey = 'karaoke-background-volume';
	let targetVolume = $state(50);
	let playing = false;
	let ready = false;
	let lastResume = 0;
	let restartAvailable = $state(false);

	function adjustVolume(level: number) {
		targetVolume = level;
		try {
			localStorage.setItem(volumeKey, String(level));
		} catch {
			/* The slider still works for this session. */
		}
		if (!player || !started || fadingOut) return;
		cancelFade?.();
		cancelFade = undefined;
		player.setVolume(level);
		if (level > 0 && player.isMuted()) player.unMute();
	}

	function restart() {
		hide(true);
		void play();
	}

	function pauseAndHide() {
		if (!player || !playing || fadingOut) {
			hide();
			return;
		}
		const volume = player.getVolume();
		cancelFade?.();
		fadingOut = true;
		cancelFade = fadeVolume(player, volume, 0, () => hide());
	}

	function remember(time: number) {
		if (!Number.isFinite(time) || time < 0) return;
		position = Math.floor(time);
		try {
			if (position) localStorage.setItem(storageKey, String(position));
			else localStorage.removeItem(storageKey);
		} catch {
			/* In-memory resume still works without storage. */
		}
	}

	function checkpoint() {
		if (player && started) remember(player.getCurrentTime());
	}

	function hide(ended = false) {
		attempt++;
		cancelFade?.();
		cancelFade = undefined;
		fadingOut = false;
		playing = false;
		if (ended) remember(0);
		else checkpoint();
		started = false;
		if (ready && player) {
			// Restore the slider only after pausing so the next embed doesn't inherit silence.
			player.pauseVideo();
			player.setVolume(targetVolume);
		}
		ready = false;
		player?.destroy();
		player = undefined;
		open = false;
		restartAvailable = false;
		status = '';
	}

	onMount(() => {
		try {
			const saved = localStorage.getItem(volumeKey);
			const level = Number(saved);
			if (saved?.trim() && Number.isInteger(level) && level >= 0 && level <= 100)
				targetVolume = level;
			const time = Number(localStorage.getItem(storageKey));
			if (Number.isSafeInteger(time) && time > 0 && (!video?.end || time < video.end))
				position = time;
		} catch {
			/* Storage may be disabled. */
		}
		return () => hide();
	});

	async function play(retryStart?: number) {
		if (!video || open) return;
		const current = ++attempt;
		const start = video.start;
		open = true;
		status = retryStart === undefined ? 'Loading YouTube…' : 'Retrying playback…';
		try {
			await tick();
			const api = await loadPlayer();
			if (current !== attempt || !container) return;
			player = new api.Player(playerTarget(container), {
				width: '100%',
				height: '100%',
				videoId: video.id,
				playerVars: {
					origin: window.location.origin,
					playsinline: 1,
					start: retryStart ?? (position || start),
					...(video.end && { end: video.end }),
				},
				events: {
					onReady() {
						if (current !== attempt) return;
						status = '';
						if (!player) return;
						ready = true;
						player.setVolume(0);
						player.playVideo();
					},
					onStateChange({ data }) {
						if (current !== attempt) return;
						if (data === 0) {
							hide(true);
							return;
						}
						if (!player || fadingOut) return;
						if (data === 1) {
							if (!started) {
								cancelFade = fadeVolume(player, 0, targetVolume, () => {
									cancelFade = undefined;
								});
							}
							started = true;
							playing = true;
							status = '';
						} else if (data === 2 && started) {
							playing = false;
							if (cancelFade) {
								cancelFade();
								cancelFade = undefined;
								player.setVolume(targetVolume);
							}
							checkpoint();
						}
					},
					onAutoplayBlocked() {
						if (current === attempt) status = 'Press Play in the video.';
					},
					onError({ data }) {
						if (current !== attempt) return;
						console.warn('YouTube player error', data);
						if (fadingOut) {
							hide();
							return;
						}
						const now = Date.now();
						const midSong = shouldResume(data, started, lastResume, now);
						// hide() checkpoints a running player. A failed start has no
						// trustworthy new time, so retry without changing the saved one.
						if (midSong) {
							lastResume = now;
							hide();
							void play(retryResumeAt(data, position, start, false) ?? position);
							return;
						}
						const earlier = retryResumeAt(data, position, start, retryStart !== undefined);
						if (!started && earlier !== null) {
							lastResume = now;
							hide();
							void play(earlier);
							return;
						}
						if (data === 5 && (retryStart !== undefined || position > start)) {
							hide();
							restartAvailable = true;
							status = 'YouTube couldn’t resume playback (error 5).';
							return;
						}
						status = playerErrorMessage(data);
					},
				},
			});
		} catch {
			if (current === attempt) status = 'YouTube unavailable. Close and try again.';
		}
	}

	function configure() {
		input = musicUrl ?? '';
		error = '';
		settings.showModal();
	}

	const save: SubmitFunction = () => {
		saving = true;
		error = '';
		return async ({ result }) => {
			saving = false;
			if (
				result.type !== 'success' ||
				!result.data ||
				!(typeof result.data.musicUrl === 'string' || result.data.musicUrl === null)
			) {
				error =
					result.type === 'failure' && typeof result.data?.error === 'string'
						? result.data.error
						: 'Could not save the video. Try again.';
				return;
			}
			settings.close();
			if (result.data.musicUrl !== musicUrl) {
				// A newly entered link starts from the top, even one played before.
				try {
					localStorage.removeItem(storageKey);
					localStorage.removeItem(keyFor(result.data.musicUrl));
				} catch {
					/* Storage may be disabled. */
				}
			}
			onSaved(result.data.musicUrl);
		};
	};
</script>

<svelte:window onpagehide={checkpoint} />

<dialog
	bind:this={settings}
	aria-labelledby="music-title"
	class="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-gray-700 bg-gray-900 p-5 text-gray-100 backdrop:bg-black/60"
>
	<form method="POST" action="?/saveMusic" use:enhance={save}>
		<fieldset disabled={saving} class="space-y-4">
			<legend id="music-title" class="mb-3 text-lg font-semibold">Background music</legend>
			<p class="text-sm text-gray-400">
				Play music between singers from this queue. The video stays off the audience display.
			</p>
			<label class="block text-sm">
				YouTube video link
				<input
					type="url"
					name="musicUrl"
					bind:value={input}
					placeholder="https://www.youtube.com/watch?v=…"
					class="mt-2 w-full rounded border-gray-700 bg-gray-950 px-3 py-2 text-base focus:border-purple-500 focus:ring-purple-500"
				/>
			</label>
			<p class="text-xs text-gray-400">
				A shared link with a start time works too. Clear the link and save to remove it.
			</p>
			{#if error}<p role="alert" class="text-sm text-red-300">{error}</p>{/if}
			<div class="flex justify-end gap-2">
				<button
					type="button"
					class="rounded px-3 py-2 hover:bg-gray-800"
					onclick={() => settings.close()}
				>
					Cancel
				</button>
				<button class="rounded bg-purple-700 px-4 py-2 font-medium hover:bg-purple-600">
					{saving ? 'Saving…' : 'Save'}
				</button>
			</div>
		</fieldset>
	</form>
</dialog>

<div
	class={[
		'@container shrink-0 border-t border-gray-800 bg-gray-900 text-sm',
		open &&
			'min-[1360px]:fixed min-[1360px]:right-4 min-[1360px]:bottom-4 min-[1360px]:w-92 min-[1360px]:overflow-hidden min-[1360px]:rounded-xl min-[1360px]:border min-[1360px]:shadow-2xl',
	]}
>
	<div class="flex items-center gap-2 px-3 py-2">
		{#if video && !restartAvailable}
			<span
				role="status"
				class={['min-w-0 flex-1 text-xs', !status && !fadingOut && 'hidden @[31rem]:block']}
			>
				{fadingOut ? 'Fading out…' : status || 'Background music'}
			</span>
			<label
				class="flex min-w-0 flex-[2] items-center gap-2 @[31rem]:max-w-56"
				title="Background music volume"
			>
				{#if targetVolume === 0}
					<VolumeX class="hidden size-4 shrink-0 text-gray-400 @[22rem]:block" />
				{:else}
					<Volume2 class="hidden size-4 shrink-0 text-purple-300 @[22rem]:block" />
				{/if}
				<input
					type="range"
					aria-label="Background music volume"
					aria-valuetext={`${targetVolume}%`}
					min="0"
					max="100"
					step="1"
					value={targetVolume}
					oninput={(event) => adjustVolume(event.currentTarget.valueAsNumber)}
					class="h-8 min-w-0 flex-1 cursor-pointer accent-purple-400"
				/>
				<span class="w-9 text-right text-xs text-gray-300 tabular-nums">{targetVolume}%</span>
			</label>
		{:else}
			<Music class="size-4 shrink-0 text-purple-300" />
		{/if}
		{#if restartAvailable}
			<div class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
				<span role="alert" class="flex-1 basis-36 text-xs text-amber-200">{status}</span>
				<button
					class="flex items-center gap-2 rounded bg-purple-700 px-3 py-2 font-medium hover:bg-purple-600"
					onclick={restart}
				>
					<RotateCcw class="size-4" /> Play from beginning
				</button>
			</div>
			<button aria-label="Close" class="rounded p-2 hover:bg-gray-800" onclick={() => hide()}>
				<X class="size-4" />
			</button>
		{:else if open}
			<button
				class="flex shrink-0 items-center gap-2 rounded bg-purple-700 px-3 py-2 font-medium hover:bg-purple-600"
				onclick={pauseAndHide}
			>
				{#if fadingOut}<X class="size-4" /> Stop now{:else if started}<Pause class="size-4" /> Pause &amp;
					hide{:else}<X class="size-4" /> Close{/if}
			</button>
		{:else if video}
			{#if position}
				<button
					aria-label="Reset playback position"
					title="Reset playback position"
					class="rounded p-2 hover:bg-gray-800"
					onclick={() => remember(0)}
				>
					<RotateCcw class="size-4" />
				</button>
			{/if}
			<button
				class="flex shrink-0 items-center gap-2 rounded bg-purple-700 px-3 py-2 font-medium hover:bg-purple-600"
				onclick={() => play()}
			>
				<Play class="size-4" />
				{#if position}
					<span>
						<span class="@max-[26rem]:sr-only">Resume</span>
						{Math.floor(position / 60)}:{String(position % 60).padStart(2, '0')}
					</span>
				{:else}
					Play
				{/if}
			</button>
			<button
				class="rounded p-2 hover:bg-gray-800"
				aria-label="Change background music"
				title="Change background music"
				onclick={configure}
			>
				<Settings2 class="size-5" />
			</button>
		{:else}
			<button class="flex-1 py-1 text-left text-gray-300 hover:text-white" onclick={configure}>
				Set background music
			</button>
		{/if}
	</div>
	{#if open}
		<div class="mx-auto h-[202px] w-full max-w-[360px] bg-black" bind:this={container}></div>
	{/if}
</div>
