<script lang="ts">
	import Promotion from './promotion.svelte';
	import IntermissionSlide from '#lib/comp/intermission-slide.svelte';
	import { onMount } from 'svelte';
	import type { PageProps } from './$types';
	import {
		DISPLAY_CHANNEL_NAME,
		defaultDisplayColors,
		displayBackground,
		createDisplayState,
		displayStateKey,
		isDisplayMessage,
		isDisplayState,
		type DisplayPatch,
		type DisplayState,
	} from '#lib/display.ts';
	import { fade, fly } from 'svelte/transition';

	let { data }: PageProps = $props();

	let colors = $derived(data.displayColors ?? defaultDisplayColors);
	const fallbackState = $derived(createDisplayState(data.eventCode, data.requestUrl));
	let storedState = $state<DisplayState | null>(null);
	let qrCode = $state('');

	const displayState = $derived(storedState ?? fallbackState);
	const requestUrl = $derived(displayState.requestUrl);
	const requestLabel = $derived(requestUrl.replace(/^https?:\/\//, ''));

	function persist(nextState: DisplayState) {
		localStorage.setItem(displayStateKey(data.eventCode), JSON.stringify(nextState));
	}

	function applyState(nextState: DisplayState) {
		const next = {
			...nextState,
			eventCode: data.eventCode,
			requestUrl: nextState.requestUrl || data.requestUrl,
			showLogo: nextState.showLogo ?? false,
			songList: nextState.songList ?? null,
		};
		storedState = next;
		persist(next);
	}

	function applyPatch(patch: DisplayPatch) {
		const next = {
			...displayState,
			...patch,
			eventCode: data.eventCode,
			updatedAt: Date.now(),
		};
		storedState = next;
		persist(next);
	}

	$effect(() => {
		const url = requestUrl;
		let cancelled = false;

		// Loaded in the browser only: the server build of qrcode needs Node's fs.
		import('qrcode')
			.then(({ default: QRCode }) =>
				QRCode.toDataURL(url, {
					errorCorrectionLevel: 'M',
					margin: 4,
					scale: 32,
					color: {
						dark: '#111827',
						light: '#ffffff',
					},
				})
			)
			.then(async (generated) => {
				const image = new Image();
				image.src = generated;
				await image.decode();
				if (!cancelled) {
					qrCode = generated;
				}
			})
			.catch((err: unknown) => console.error(err));

		return () => {
			cancelled = true;
		};
	});

	onMount(() => {
		const stored = localStorage.getItem(displayStateKey(data.eventCode));
		if (stored) {
			try {
				const parsed: unknown = JSON.parse(stored);
				if (isDisplayState(parsed) && parsed.eventCode === data.eventCode) {
					applyState(parsed);
				}
			} catch (err) {
				console.error(err);
			}
		}

		const channel = new BroadcastChannel(DISPLAY_CHANNEL_NAME);
		channel.onmessage = (event: MessageEvent<unknown>) => {
			const message = event.data;
			if (!isDisplayMessage(message) || message.eventCode !== data.eventCode) {
				return;
			}

			if (message.type === 'display:colors') {
				colors = message.colors;
				return;
			}

			if (message.type === 'display:sync') {
				applyState(message.state);
				return;
			}

			if (message.type === 'display:patch') {
				applyPatch(message.patch);
				return;
			}
		};

		return () => {
			channel.close();
		};
	});
</script>

<svelte:head>
	<title>{data.eventName} Display</title>
</svelte:head>

<main
	class="relative h-dvh overflow-hidden bg-[#05050a] text-white"
	style:background={displayBackground(colors)}
>
	{#if displayState.mode === 'promotion'}
		{#key JSON.stringify(displayState.upNext)}
			<Promotion eventName={data.eventName} {qrCode} {requestLabel} upNext={displayState.upNext} />
		{/key}
	{:else if displayState.mode === 'break'}
		{#key displayState.intermissionRevision}
			<div class="absolute inset-0">
				<IntermissionSlide eventCode={data.eventCode} />
			</div>
		{/key}
	{:else if displayState.songList}
		{#key displayState.songList.listId}
			<section
				transition:fade|global
				class="absolute inset-0 flex flex-col px-[3vw] py-[3vh]"
				aria-label={`Song suggestions from ${displayState.songList.title}`}
			>
				<header class="mb-[2vh] flex shrink-0 items-end justify-between gap-[3vw]">
					<div class="min-w-0">
						<div class="text-[1.15vw] tracking-[0.24em] text-cyan-100/65 uppercase">
							Pick your next song
						</div>
						<h1 class="mt-[0.4vh] truncate text-[3vw] leading-none font-semibold">
							{displayState.songList.title}
						</h1>
					</div>
					<div class="shrink-0 text-[1vw] tracking-[0.14em] text-white/40 uppercase">
						{displayState.songList.songs.length} suggestions
					</div>
				</header>

				<div
					class="grid min-h-0 flex-1 grid-cols-4 gap-[1.1vw]"
					style:grid-template-rows={`repeat(${Math.ceil(displayState.songList.songs.length / 4)}, minmax(0, 1fr))`}
				>
					{#each displayState.songList.songs as song, index (`${song.title}|${song.artist}|${index}`)}
						<article
							class="flex min-h-0 items-center gap-[0.9vw] overflow-hidden rounded-[0.7vw] border border-white/15 bg-white/[0.07] px-[1vw] py-[0.8vh] shadow-lg backdrop-blur-sm"
						>
							<div
								class="grid size-[2.1vw] shrink-0 place-items-center rounded-full bg-purple-400/20 text-[0.9vw] font-semibold text-purple-100"
							>
								{index + 1}
							</div>
							<div class="min-w-0">
								<div class="truncate text-[1.35vw] leading-tight font-semibold">{song.title}</div>
								<div class="mt-[0.35vh] truncate text-[0.95vw] leading-tight text-white/55">
									{song.artist}
								</div>
							</div>
						</article>
					{/each}
				</div>

				{#if displayState.showRequestUrl}
					<footer class="mt-[1.6vh] shrink-0 text-right text-[1.1vw] text-white/45">
						Request yours at <span class="font-semibold text-white/75">{requestLabel}</span>
					</footer>
				{/if}
			</section>
		{/key}
	{:else}
		{#if displayState.showRequestUrl}
			<div transition:fade|global class="absolute top-6 left-6 max-w-[34vw] px-5 py-3 text-white">
				<div class="text-[0.8vmin] tracking-[0.18em] text-white/45 uppercase">Requests</div>
				<div class="mt-1 truncate text-[2vmin] font-semibold">{requestLabel}</div>
			</div>
		{/if}

		{#if displayState.showQr}
			<section
				transition:fade|global
				class="absolute top-1/2 left-8 flex w-[min(32vw,max-content)] -translate-y-1/2 flex-col items-start gap-5 p-7 shadow-2xl"
			>
				<div>
					<div class="text-[1vmin] tracking-[0.2em] text-cyan-100/65 uppercase">Want to sing?</div>
					{#if qrCode}
						<div class="my-[1vmin] text-[2vmin] leading-tight font-semibold text-white">
							Scan to request a song
						</div>
						<img
							src={qrCode}
							alt="QR code for song requests"
							class="aspect-square w-[17vmin] rounded bg-white"
						/>
					{/if}
				</div>
			</section>
		{/if}

		{#if displayState.showLogo}
			<img
				transition:fade|global
				src="/lost-in-karaoke.webp"
				alt="Lost in Karaoke"
				class="pointer-events-none absolute top-3/4 left-1/2 w-[min(32vw,44vmin)] -translate-x-1/2 -translate-y-1/2 drop-shadow-[0_24px_55px_rgba(0,0,0,0.65)]"
			/>
		{/if}

		{#if displayState.upNext}
			{#key `${displayState.upNext.singer}|${displayState.upNext.title}|${displayState.upNext.artist}|${displayState.upNext.randomLabel}`}
				<section
					transition:fly|global={{ opacity: 0, y: '100%', duration: 600 }}
					class="absolute bottom-8 left-8 max-w-[34vw] rounded-lg border border-white/35 bg-black/55 px-6 py-5 shadow-2xl backdrop-blur-xl"
				>
					<div class="text-[0.8vmin] tracking-[0.2em] text-purple-100/80 uppercase">Up next</div>
					<div class="mt-2 truncate text-[5vmin] leading-none font-semibold">
						{displayState.upNext.singer}
					</div>
					{#if displayState.upNext.title}
						<div class="mt-4 truncate text-[2vmin] text-white/80">
							{displayState.upNext.title}
						</div>
					{/if}
					{#if displayState.upNext.artist}
						<div class="mt-1 truncate text-[1.5vmin] text-white/50">
							{displayState.upNext.artist}
						</div>
					{/if}
					{#if displayState.upNext.randomLabel}
						<div
							class="mt-4 inline-flex max-w-full rounded bg-cyan-400/15 px-3 py-1 text-[1vmin] font-semibold tracking-[0.12em] text-cyan-100 uppercase"
						>
							<span class="truncate">{displayState.upNext.randomLabel}</span>
						</div>
					{/if}
				</section>
			{/key}
		{/if}
	{/if}
</main>
