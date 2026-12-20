<script lang="ts">
	import { page as route } from '$app/state';
	import { ArrowLeft, Bookmark, ChevronRight, ListMusic } from '@lucide/svelte';
	import { parseSongValue, songValue } from '#lib/random-lists.ts';
	import { createSongSearch } from '#lib/song-search.ts';
	import { S, type Song } from '#lib/types.ts';
	import { innerHeight } from 'svelte/reactivity/window';
	import { invalidateAll } from '$app/navigation';
	import { createQueuePoller } from '#lib/queue-poller.ts';
	import { readSavedSongs, savedSongsKey, toggleSong, type SavedSong } from '#lib/saved-songs.ts';
	import { enhance, type SubmitFunction } from '$app/forms';
	import type { PageProps } from './$types';
	import { resolve } from '$app/paths';
	import { onDestroy, onMount } from 'svelte';
	import { Debounced, onClickOutside } from 'runed';
	import { explicitLookup, explicitTracks } from '#lib/moderation.ts';
	import KioskPrompt from './kiosk-prompt.svelte';
	import RandomPickerDialog from '#lib/comp/random-picker-dialog.svelte';
	import type { RandomListItem, RandomPickerList } from '#lib/random-lists.ts';

	type RandomSourceFormState = {
		listId: number;
		listKind: 'song' | 'artist';
		rolledArtist?: string;
	};

	let { data, form }: PageProps = $props();

	const eventCode = $derived(route.params.eventCode!);
	const kiosk = $derived(route.url.searchParams.has('kiosk') && !data.readonly);
	const canSave = $derived(!data.readonly && !kiosk);
	let kioskPrompt: KioskPrompt | undefined = $state();
	let sending = $state(false);
	let sent = $state(false);
	let confirmationTimer: ReturnType<typeof setTimeout> | undefined;
	onDestroy(() => clearTimeout(confirmationTimer));
	const storageKey = $derived(savedSongsKey(data.venueCode ?? eventCode));
	let requestsOpen = $derived(data.requestsOpen);
	let saved = $state.raw<SavedSong[]>([]);
	let temporary = $state(false);
	let requestError = $state('');
	let rejected = $state(false);
	let waits = $state<Record<number, string>>();
	let refreshWaits: (() => Promise<void>) | undefined;
	let availabilityStale = $state(false);
	const declined = $derived(data.requests.filter((r) => r.declined));
	let dismissed = $state<number[]>([]);
	const notice = $derived(declined.find((r) => !dismissed.includes(r.id)));
	let songs: Song[] = $state.raw([]);
	const hideExplicit = $derived(data.hideExplicit);
	const blocked = $derived(hideExplicit ? explicitLookup(explicitTracks(songs)) : null);
	const visibleSaved = $derived(
		!blocked
			? saved
			: !songs.length
				? []
				: saved.filter((song) => !blocked?.(song.title, song.artist))
	);
	const savedKeys = $derived(new Set(saved.map((song) => songValue(song.title, song.artist))));
	const viewingSaved = $derived(canSave && route.url.searchParams.get('playlist') === 'saved');
	const playlist = $derived(
		viewingSaved
			? {
					title: 'My saved songs',
					songs: visibleSaved.map((song) => ({ ...song, id: songValue(song.title, song.artist) })),
				}
			: data.featuredLists.find(
					(list) => String(list.id) === route.url.searchParams.get('playlist')
				)
	);

	function toggleSaved(title: string, artist: string) {
		saved = toggleSong(saved, title, artist);
		try {
			localStorage.setItem(storageKey, JSON.stringify(saved));
			temporary = false;
		} catch {
			temporary = true;
		}
	}

	function setAvailability(open: boolean) {
		requestsOpen = open;
		if (open) rejected = false;
		else {
			menuOpen = false;
			activePickerList = null;
			namePrompt = false;
			kioskPrompt?.dismiss();
		}
	}

	const submitRequest: SubmitFunction = async ({ cancel, formData }) => {
		formData.set('eventCode', data.eventCode);
		if (!requestsOpen || sending || (!kiosk && !requireName())) {
			cancel();
			return;
		}
		sent = false;
		requestError = '';
		if (kiosk) {
			const song = parseSongValue(String(formData.get('song')));
			const name = song && (await kioskPrompt?.ask(...song));
			if (!name || !requestsOpen || !kiosk || formData.get('eventCode') !== data.eventCode) {
				cancel();
				return;
			}
			formData.set('name', name);
			sending = true;
		} else {
			saveName();
		}
		return async ({ result, update }) => {
			sending = false;
			if (kiosk && result.type === 'success') {
				sent = true;
				clearTimeout(confirmationTimer);
				confirmationTimer = setTimeout(() => (sent = false), 4000);
				search = '';
				selectedStyle = '';
				page = 0;
				artistRollSource = null;
				return;
			}
			if (kiosk && result.type === 'error') {
				requestError = 'Could not confirm your request. Check with the host before trying again.';
				return;
			}
			if (result.type === 'failure' && result.status !== 409) {
				requestError =
					typeof result.data?.error === 'string'
						? result.data.error
						: 'Could not send your request.';
				return;
			}
			if (result.type === 'failure' && result.status === 409) {
				rejected = true;
				setAvailability(false);
				await invalidateAll();
				return;
			}
			await update();
		};
	};

	$effect(() => {
		if (data.readonly || (!data.isActive && !data.betweenEvents)) return;
		const currentCode = data.eventCode;
		const active = data.isActive;
		const url = resolve(`event/${eventCode}/availability`);
		const params = kiosk ? '?kiosk=1' : data.requests.length ? '?requests' : '';
		const poller = createQueuePoller<{
			eventCode: string;
			active: boolean;
			hideExplicit: boolean;
			declinedCount: number;
			requestsOpen: boolean;
			waits?: Record<number, string>;
		}>({
			url: () => url + (requestsDialog?.open ? '?requests&waits' : params),
			intervalMs: 15000,
			isActive: () => !document.hidden,
			onData: (availability) => {
				if (availability.eventCode !== currentCode || availability.active !== active) {
					setAvailability(false);
					requestsDialog?.close();
					artistRollSource = null;
					requestError = '';
					void invalidateAll();
					return;
				}
				if (
					availability.hideExplicit !== hideExplicit ||
					availability.declinedCount !== declined.length
				) {
					activePickerList = null;
					kioskPrompt?.dismiss();
					void invalidateAll();
				}
				if (availability.waits) waits = availability.waits;
				setAvailability(availability.active && availability.requestsOpen);
			},
			onStale: (stale) => (availabilityStale = stale),
		});
		refreshWaits = poller.refresh;
		function refresh() {
			if (!document.hidden) void poller.refresh();
		}
		document.addEventListener('visibilitychange', refresh);
		window.addEventListener('online', refresh);
		return () => {
			poller.stop();
			document.removeEventListener('visibilitychange', refresh);
			window.removeEventListener('online', refresh);
		};
	});

	// Keep in-memory saves across playlist navigation even when storage is disabled.
	$effect(() => {
		const key = storageKey;
		if (!canSave) return;
		function syncSaved(event: StorageEvent) {
			if (event.key === key || event.key === null) saved = readSavedSongs(event.newValue);
		}
		try {
			saved = readSavedSongs(localStorage.getItem(key));
			temporary = false;
		} catch {
			saved = [];
			temporary = true;
		}
		window.addEventListener('storage', syncSaved);

		return () => window.removeEventListener('storage', syncSaved);
	});

	let playlistMenu = $state<HTMLDetailsElement>();

	function dismissPlaylists(event: Event) {
		if (playlistMenu?.open && !playlistMenu.contains(event.target as Node)) {
			playlistMenu.open = false;
		}
	}

	function handleEscape(event: KeyboardEvent) {
		if (event.key === 'Escape' && playlistMenu?.open) {
			playlistMenu.open = false;
			playlistMenu.querySelector('summary')?.focus();
		}
	}

	let search = $state('');
	let debouncedSearch = new Debounced(() => search, 150);
	let selectedStyle = $state('');
	let userName = $state('');
	let menuOpen = $state(false);
	let namePrompt = $state(false);
	let activePickerList = $state<RandomPickerList | null>(null);
	let randomSongValue = $state('');
	let randomSongSource = $state<RandomSourceFormState | null>(null);
	let artistRollSource = $state<RandomSourceFormState | null>(null);
	let styles: string[] = $state.raw([]);
	const searchSongs = $derived(
		createSongSearch(hideExplicit ? songs.filter((song) => !song[S.EXPLICIT]) : songs)
	);
	let loading = $state(true);
	// svelte-ignore non_reactive_update
	let ffield: HTMLInputElement | undefined;
	// svelte-ignore non_reactive_update
	let nameInput: HTMLInputElement | undefined;
	// svelte-ignore non_reactive_update
	let randomSongForm: HTMLFormElement | undefined;
	// svelte-ignore non_reactive_update
	let requestsDialog: HTMLDialogElement;
	let randomMenu: HTMLDivElement | undefined = $state();

	const clickOutside = onClickOutside(
		() => randomMenu,
		() => {
			clickOutside.stop();
			menuOpen = false;
		},
		{ immediate: false }
	);

	function openRandomMenu() {
		if (menuOpen) {
			menuOpen = false;
			clickOutside.stop();
		} else {
			menuOpen = true;
			clickOutside.start();
		}
	}

	const filtered = $derived(searchSongs(debouncedSearch.current, selectedStyle));

	// Pagination
	let page = $state(0);
	let rowHeight = 61;
	let headerHeight = $state(51);

	let noticeHeight = $state(0);
	let filterFooterHeight = 150;

	let pageSize = $derived(
		Math.max(
			1,
			Math.floor(
				((innerHeight.current ?? 600) - (headerHeight + filterFooterHeight + noticeHeight)) /
					rowHeight
			)
		)
	);

	let totalPages = $derived(Math.ceil(filtered.length / pageSize));
	const currentPage = $derived(Math.max(0, Math.min(page, totalPages - 1)));
	let pageItems = $derived(filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize));
	let showNamePrompt = $derived((form?.error || namePrompt) && !userName.trim());
	let pickerItems = $derived(activePickerList?.items ?? []);
	let pickerTitle = $derived.by(() => {
		if (!activePickerList) {
			return 'Rolling list';
		}

		return activePickerList.kind === 'song'
			? `Rolling ${activePickerList.title}`
			: `Finding from ${activePickerList.title}`;
	});
	let pickerPickedLabel = $derived(
		activePickerList?.kind === 'song'
			? kiosk
				? 'Your song!'
				: 'Requesting this one...'
			: 'Searching this artist...'
	);

	// Reset page when filters change
	$effect(() => {
		void search;
		void selectedStyle;
		page = 0;
	});

	const STORED_NAME_KEY = 'my-name';
	onMount(() => {
		fetch('/songs.json')
			.then((r) => r.json<Song[]>())
			.catch((err) => (console.error(err), []))
			.then((arr) => ((songs = arr), (loading = false)));
		fetch('/styles.json')
			.then((r) => r.json<string[]>())
			.catch((err) => (console.error(err), []))
			.then((arr) => (styles = arr));
	});

	$effect(() => {
		if (kiosk) {
			userName = '';
			return;
		}
		try {
			userName = localStorage.getItem(STORED_NAME_KEY) ?? '';
		} catch {
			/* Names can still be entered for this visit. */
		}
	});

	function requireName() {
		if (userName.trim()) {
			return true;
		}

		namePrompt = true;
		menuOpen = false;
		nameInput?.focus();
		return false;
	}

	function saveName() {
		if (kiosk) return;
		try {
			if (userName) localStorage.setItem(STORED_NAME_KEY, userName);
		} catch {
			/* Storage may be disabled. */
		}
	}

	function openPicker(list: RandomPickerList) {
		if (!kiosk && !requireName()) {
			return;
		}

		saveName();
		menuOpen = false;
		clickOutside.stop();
		activePickerList = list;
	}

	function handleRandomPick(item: RandomListItem) {
		const list = activePickerList;
		activePickerList = null;

		if (!requestsOpen) return;
		if (list?.kind === 'song') {
			randomSongValue = item.value;
			randomSongSource = {
				listId: list.id,
				listKind: list.kind,
			};
			setTimeout(() => randomSongForm?.requestSubmit());
			return;
		}

		if (list?.kind === 'artist') {
			artistRollSource = {
				listId: list.id,
				listKind: list.kind,
				rolledArtist: item.value,
			};
			search = item.value;
			selectedStyle = '';
			setTimeout(() => ffield?.focus());
		}
	}

	function openRequestsDialog() {
		waits = undefined;
		requestsDialog.showModal();
		void refreshWaits?.();
	}

	function closeRequestsDialog() {
		requestsDialog.close();
	}

	function formatTime(dateStr: string) {
		const date = new Date(dateStr);
		return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	}
</script>

<svelte:window onclick={dismissPlaylists} onfocusin={dismissPlaylists} onkeydown={handleEscape} />

<svelte:head>
	<title>{playlist ? playlist.title + ' · ' : ''}{data.eventName}</title>
</svelte:head>
<div
	class={[
		'mx-auto flex h-dvh max-w-5xl flex-col',
		!data.isActive && !data.betweenEvents && 'items-center justify-center',
	]}
>
	{#if !data.isActive && !data.betweenEvents}
		<div
			class="flex flex-col gap-6 rounded-2xl border border-purple-600 p-6 text-center shadow-md shadow-purple-400"
		>
			<h3 class="text-xl font-semibold">{data.eventName} is over.</h3>
			<span>Thanks for joining!</span>
			{#if !kiosk}<a
					href={resolve('/')}
					class="rounded bg-purple-600 px-3 py-1 text-sm font-medium hover:bg-purple-500"
				>
					Return Home
				</a>{/if}
		</div>
	{:else}
		<!-- Header -->
		<header
			class="flex items-center gap-3 border-b border-gray-800 px-4 py-2"
			bind:clientHeight={headerHeight}
		>
			{#if kiosk}
				<span class="rounded bg-purple-950 px-2 py-1 text-sm text-purple-200">Kiosk</span>
			{:else}
				<a href={resolve('/')} aria-label="Home">
					<svg class="h-8 w-8 text-purple-500" viewBox="0 0 640 640" fill="currentColor">
						<path
							d="M499.7 70.8C507.5 76.8 512 86.1 512 96L512 192C512 206.7 502 219.5 487.8 223L384 249L384 464C384 517 333.9 560 272 560C210.1 560 160 517 160 464C160 411 210.1 368 272 368C289.2 368 305.5 371.3 320 377.2L320 128C320 113.3 330 100.5 344.2 97L472.2 65C481.8 62.6 491.9 64.8 499.7 70.8z"
						></path>
					</svg>
				</a>
			{/if}

			<h1 class="min-w-0 truncate text-lg font-semibold">{data.eventName || 'Karaoke'}</h1>
			{#if data.readonly}
				<div class="ml-auto">
					<a href={resolve('/')} class="rounded border border-purple-600 px-3 py-1">Home</a>
				</div>
			{:else}
				<div class="relative ml-auto flex items-center gap-2">
					{#if !kiosk && data.requests.length > 0}
						<button
							onclick={openRequestsDialog}
							class="rounded-full bg-purple-600 px-2 py-0.5 text-xs transition-colors hover:bg-purple-500"
							title="View your requests"
						>
							{data.requests.length}
						</button>
					{/if}
					{#if requestsOpen && !kiosk}
						<input
							type="text"
							data-1p-ignore
							bind:this={nameInput}
							bind:value={userName}
							onblur={saveName}
							placeholder="Name / group"
							aria-label="Your name or shared group name"
							class="w-32 rounded bg-gray-800 px-2 py-1 text-base placeholder-gray-500 focus:ring-1 focus:ring-purple-500 focus:outline-none"
						/>
						{#if showNamePrompt}
							<div class="absolute top-full right-6 z-10 w-max rounded bg-rose-600 px-2 py-1">
								Please set your name to request ↑
							</div>
						{/if}
					{/if}
					{#if requestsOpen && !playlist && data.randomLists.length > 0}
						<div class="relative" bind:this={randomMenu}>
							<button
								type="button"
								aria-label="Open event menu"
								aria-haspopup="menu"
								aria-expanded={menuOpen}
								onclick={openRandomMenu}
								class="flex size-9 items-center justify-center rounded bg-gray-800 text-gray-200 transition-colors hover:bg-gray-700"
							>
								<svg
									xmlns="http://www.w3.org/2000/svg"
									viewBox="0 0 640 640"
									fill="currentColor"
									class="size-6"
								>
									<path
										d="M518.6 256.4C550.9 259.7 576.1 286.9 576.1 320.1L576.1 512.1L575.8 518.6C572.7 548.7 548.8 572.7 518.7 575.7L512.2 576L320.2 576L313.7 575.7C283.6 572.6 259.6 548.7 256.6 518.6L256.3 512.1L256.3 481.9L294.6 492.2L300.6 493.6C301.8 493.9 303 494.1 304.3 494.3L304.3 512.1C304.3 520.9 311.5 528.1 320.3 528.1L512.3 528.1C521.1 528.1 528.3 520.9 528.3 512.1L528.3 320.1C528.3 311.3 521.1 304.1 512.3 304.1L469.2 304.1L482.1 256.1L512.3 256.1L518.8 256.4zM119.5 110.2C131.6 78.4 164.6 59.3 198.2 64.8L205.4 66.4L394.9 117.2L401.9 119.4C436 132.4 455.4 169.3 445.8 205.3L395 394.9L392.7 401.9C380.6 433.7 347.6 452.8 314 447.3L306.8 445.8L117.3 395C81.3 385.3 59 350 64.9 314L66.4 306.8L117.2 117.3L119.5 110.3zM190 112.1C179.2 110.6 168.6 116.8 164.6 126.9L163.3 130.8L112.9 319.2C109.5 332 117.1 345.2 129.9 348.6L319.4 399.4L319.4 399.4C331.4 402.6 343.7 396.2 348 384.8L348.8 382.4L399.6 192.9L400.4 188.4C401.1 178.1 395.1 168.3 385.4 164.4L381.6 163.2L194.7 113.1L190.2 112.1zM310.1 361.3C296.7 369 279.6 364.4 271.9 351.1C264.1 337.7 268.7 320.5 282.1 312.8C295.5 305.1 312.6 309.7 320.4 323.1C328.1 336.4 323.5 353.6 310.1 361.3zM189.1 320.3C175.7 328 158.6 323.4 150.9 310.1C143.1 296.7 147.7 279.5 161.1 271.8C174.5 264.1 191.6 268.7 199.4 282.1C207.1 295.4 202.5 312.6 189.1 320.3zM270.1 280.3C256.7 288 239.6 283.4 231.9 270.1C224.1 256.7 228.7 239.5 242.1 231.8C255.5 224.1 272.6 228.7 280.4 242.1C288.1 255.4 283.5 272.6 270.1 280.3zM351.1 240.3C337.7 248 320.6 243.4 312.9 230.1C305.1 216.7 309.7 199.5 323.1 191.8C336.5 184.1 353.6 188.7 361.4 202.1C369.1 215.4 364.5 232.6 351.1 240.3zM230.1 199.3C216.7 207 199.6 202.4 191.9 189.1C184.1 175.7 188.7 158.5 202.1 150.8C215.5 143.1 232.6 147.7 240.4 161.1C248.1 174.4 243.5 191.6 230.1 199.3z"
									></path>
								</svg>
							</button>
							{#if menuOpen}
								<div
									role="menu"
									class="absolute top-full right-0 z-20 mt-2 w-56 overflow-hidden rounded-lg border border-gray-700 bg-gray-900 py-1 shadow-lg shadow-black/30"
								>
									{#each data.randomLists as list (list.id)}
										<button
											type="button"
											role="menuitem"
											onclick={() => openPicker(list)}
											class="block w-full px-3 py-2 text-left text-sm hover:bg-gray-800"
										>
											{list.kind === 'song' ? `Roll ${list.title}` : list.title}
										</button>
									{/each}
								</div>
							{/if}
						</div>
					{/if}
				</div>
			{/if}
		</header>

		<div bind:clientHeight={noticeHeight} role="status" class="shrink-0">
			{#if notice && !kiosk}
				<div
					class="flex items-center justify-between gap-3 bg-amber-950 px-4 py-2 text-sm text-amber-100"
				>
					<p>The host declined “{notice.title}” for this event. Please choose another song.</p>
					<button
						class="rounded px-2 py-1 underline"
						onclick={() => (dismissed = [...dismissed, notice.id])}
					>
						Dismiss
					</button>
				</div>
			{/if}
			{#if kiosk && (sent || sending)}
				<p class="bg-emerald-950 px-4 py-2 text-emerald-200">
					{sending ? 'Sending request…' : 'Request sent to the host.'}
				</p>
			{/if}
			{#if requestError && requestsOpen}<p class="bg-amber-950/60 px-4 py-2 text-sm text-amber-200">
					{requestError}
				</p>{/if}
			{#if !data.readonly && !requestsOpen}
				<p class="bg-amber-950/60 px-4 py-2 text-sm text-amber-200">
					<strong>{data.betweenEvents ? 'No event is live right now.' : 'Requests paused.'}</strong>
					{rejected ? 'Your request wasn’t sent. ' : ''}You can still browse{canSave
						? ' and save'
						: ''} songs.
				</p>
			{/if}
			{#if availabilityStale && !data.readonly}
				<p class="px-4 py-1 text-sm text-amber-200">
					Checking whether requests are open. {canSave ? 'You can still save songs.' : ''}
				</p>
			{/if}
			{#if temporary && canSave}
				<p class="px-4 py-1 text-sm text-amber-200">
					Browser storage unavailable. Saved songs will only last until you leave this page.
				</p>
			{/if}
		</div>

		{#snippet requestButton(title: string, artist: string)}
			{@const alreadyRequested = data.requests.find(
				(r) => r.title === title && r.artist === artist
			)}
			{#if !data.readonly}
				{#if canSave}
					{@const isSaved = savedKeys.has(songValue(title, artist))}
					<button
						type="button"
						aria-pressed={isSaved}
						aria-label={`Save ${title} by ${artist}`}
						title={isSaved ? 'Remove from saved songs' : 'Save song'}
						onclick={() => toggleSaved(title, artist)}
						class={[
							'ml-1 grid size-10 shrink-0 place-items-center rounded hover:bg-purple-900/40',
							isSaved ? 'text-purple-300' : 'text-gray-400',
						]}
					>
						<Bookmark class={['size-5', isSaved && 'fill-current']} />
					</button>
				{/if}
				{#if alreadyRequested?.declined}
					<span class="ml-2 text-sm text-amber-300">Declined</span>
				{:else if alreadyRequested}
					<span class="ml-2 shrink-0 rounded bg-gray-700 px-3 py-1 text-sm text-gray-400">
						Requested
					</span>
				{:else if requestsOpen}
					<button
						type="submit"
						name="song"
						disabled={sending}
						value={songValue(title, artist)}
						class="ml-2 shrink-0 rounded bg-purple-600 px-3 py-1 text-sm font-medium hover:bg-purple-500"
					>
						Request
					</button>
				{/if}
			{/if}
		{/snippet}

		{#if playlist}
			<section class="flex min-h-0 flex-1 flex-col" aria-labelledby="playlist-title">
				<div class="border-b border-gray-800 px-4 py-3">
					<a
						href={resolve(`event/${eventCode}${kiosk ? '?kiosk=1' : ''}`)}
						class="inline-flex items-center gap-1 py-1 text-sm text-purple-300 hover:underline"
					>
						<ArrowLeft class="size-4" /> All songs
					</a>
					<h2 id="playlist-title" class="mt-1 text-xl font-semibold wrap-anywhere">
						{playlist.title}
					</h2>
					{#if viewingSaved}
						<p class="mt-1 text-sm text-gray-400">
							Saved in this browser for this {data.venueCode ? 'venue' : 'event'}. Only songs you
							request go to the host.
						</p>
					{/if}
				</div>
				<form method="POST" use:enhance={submitRequest} class="overflow-y-auto">
					<input type="hidden" name="name" value={kiosk ? '' : userName} />
					{#each playlist.songs as song (song.id)}
						<div class="flex items-center border-b border-gray-800/50 px-4 py-3">
							<div class="min-w-0 flex-1 wrap-anywhere">
								<div class="font-medium">{song.title}</div>
								<div class="text-sm text-gray-400">{song.artist}</div>
							</div>
							{@render requestButton(song.title, song.artist)}
						</div>
					{:else}
						<p class="px-4 py-8 text-center text-gray-400">
							Tap the bookmark beside a song to save it here.
						</p>
					{/each}
				</form>
			</section>
		{:else}
			<!-- Search and filters -->
			<div class="space-y-2 border-b border-gray-800 px-4 py-3">
				<div class="flex items-center gap-2">
					<div class="relative min-w-0 flex-1">
						<input
							bind:this={ffield}
							type="search"
							bind:value={search}
							placeholder="Search by title, artist, or both"
							class="w-full rounded bg-gray-800 py-2 pr-12 pl-3 placeholder-gray-500 focus:ring-1 focus:ring-purple-500 focus:outline-none"
						/>
						{#if search}
							<button
								aria-label="Clear text"
								onclick={() => ((search = ''), ffield?.focus())}
								class="absolute inset-y-0 right-0 flex w-10 items-center justify-center"
							>
								<svg
									xmlns="http://www.w3.org/2000/svg"
									fill="none"
									viewBox="0 0 24 24"
									stroke-width="1.5"
									stroke="currentColor"
									class="size-6"
								>
									<path
										stroke-linecap="round"
										stroke-linejoin="round"
										d="m9.75 9.75 4.5 4.5m0-4.5-4.5 4.5M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
									></path>
								</svg>
							</button>
						{/if}
					</div>
					{#if canSave || data.featuredLists.length}
						<details class="group relative shrink-0" bind:this={playlistMenu}>
							<summary
								aria-label="Playlists"
								title="Playlists"
								class="flex h-11 cursor-pointer list-none items-center justify-center gap-2 rounded border border-purple-700 bg-purple-950/50 px-3 text-purple-200 group-open:bg-purple-800 hover:bg-purple-900/60 [&::-webkit-details-marker]:hidden"
							>
								<ListMusic class="size-5" />
								<span class="hidden text-sm font-medium sm:inline">Playlists</span>
							</summary>
							<nav
								aria-label="Playlists"
								class="absolute top-full right-0 z-20 mt-2 max-h-[50dvh] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain rounded-lg border border-gray-700 bg-gray-900 text-sm shadow-xl shadow-black/50"
							>
								{#if canSave}
									<a
										href={resolve(`event/${eventCode}?playlist=saved`)}
										class="flex items-center gap-3 px-4 py-3 text-purple-200 hover:bg-gray-800"
									>
										<Bookmark class="size-5 shrink-0 fill-current" />
										<span class="flex-1 font-medium">My saved songs</span>
										<span class="text-xs">
											{visibleSaved.length}
											{visibleSaved.length === 1 ? 'song' : 'songs'}
										</span>
										<ChevronRight class="size-4 shrink-0" />
									</a>
								{/if}
								{#if data.featuredLists.length}
									{#if canSave}<hr class="border-gray-700" />{/if}
									<h2 class="px-4 pt-3 font-semibold text-purple-200">Featured playlists</h2>
									{#each data.featuredLists as list (list.id)}
										<a
											href={resolve(
												`event/${eventCode}?playlist=${list.id}${kiosk ? '&kiosk=1' : ''}`
											)}
											class="flex items-center gap-3 px-4 py-3 hover:bg-gray-800"
										>
											<ListMusic class="size-5 shrink-0 text-purple-300" />
											<span class="min-w-0 flex-1 font-medium wrap-anywhere">{list.title}</span>
											<span class="text-xs text-purple-200">
												{list.songs.length}
												{list.songs.length === 1 ? 'song' : 'songs'}
											</span>
											<ChevronRight class="size-4 shrink-0 text-purple-300" />
										</a>
									{/each}
								{/if}
							</nav>
						</details>
					{/if}
				</div>
				<div class="flex items-center gap-2">
					<select
						bind:value={selectedStyle}
						class="rounded bg-gray-800 px-2 py-1 text-sm focus:ring-1 focus:ring-purple-500 focus:outline-none"
					>
						<option value="">All styles</option>
						{#each styles as style (style)}
							<option value={style}>{style}</option>
						{/each}
					</select>
					<span class="ml-auto text-sm text-gray-500">
						{filtered.length.toLocaleString()} songs
					</span>
				</div>
			</div>

			<!-- Song list -->
			<form method="POST" use:enhance={submitRequest} bind:this={randomSongForm} class="hidden">
				<input type="hidden" name="name" value={kiosk ? '' : userName} />
				<input type="hidden" name="song" value={randomSongValue} />
				{#if randomSongSource}
					<input type="hidden" name="randomListId" value={randomSongSource.listId} />
					<input type="hidden" name="randomListKind" value={randomSongSource.listKind} />
				{/if}
			</form>

			<form method="POST" use:enhance={submitRequest} class="min-h-0 flex-1 overflow-y-auto">
				<input type="hidden" name="name" value={kiosk ? '' : userName} />
				{#if artistRollSource}
					<input type="hidden" name="randomListId" value={artistRollSource.listId} />
					<input type="hidden" name="randomListKind" value={artistRollSource.listKind} />
					<input type="hidden" name="randomRolledArtist" value={artistRollSource.rolledArtist} />
				{/if}
				<div class="min-h-0 overflow-y-auto">
					{#if loading}
						<div class="flex h-48 items-center justify-center text-purple-300">
							<svg
								xmlns="http://www.w3.org/2000/svg"
								viewBox="0 0 640 640"
								class="size-10 animate-bounce"
								fill="currentColor"
							>
								<path
									d="M499.7 70.8C507.5 76.8 512 86.1 512 96L512 192C512 206.7 502 219.5 487.8 223L384 249L384 464C384 517 333.9 560 272 560C210.1 560 160 517 160 464C160 411 210.1 368 272 368C289.2 368 305.5 371.3 320 377.2L320 128C320 113.3 330 100.5 344.2 97L472.2 65C481.8 62.6 491.9 64.8 499.7 70.8z"
								></path>
							</svg>
						</div>
					{:else}
						{#each pageItems as song (song)}
							<div class="flex items-center border-b border-gray-800/50 px-4 py-2">
								<div class="min-w-0 flex-1">
									<div class="truncate font-medium">
										{song[S.TITLE]}
										{#if song[S.STYLES].includes('Christmas')}
											<svg
												xmlns="http://www.w3.org/2000/svg"
												viewBox="0 0 640 640"
												class="relative -top-0.5 inline size-5 text-emerald-700"
												fill="currentColor"
											>
												<path
													d="M320 66.2C326.5 66.2 332.7 69.1 336.9 74.2L467.8 234.2L469.6 236.8C473.3 243 473.8 250.7 470.6 257.4C467 265 459.3 269.9 450.9 269.9L423.1 269.9L514.3 376.5C520.4 383.6 521.8 393.6 517.9 402.1C514 410.6 505.5 416.1 496.1 416.1L443.1 416.1L546.3 536.5L548.4 539.3C552.7 546.1 553.4 554.7 549.9 562.1C546 570.6 537.5 576.1 528.1 576.1L112 576C102.6 576 94.1 570.5 90.2 562C86.3 553.5 87.7 543.5 93.8 536.3L197 416L144 416C134.6 416 126.1 410.5 122.2 402C118.3 393.5 119.7 383.5 125.8 376.4L217 269.8L189.2 269.8C180.8 269.8 173.1 264.9 169.5 257.3C165.9 249.7 167 240.7 172.3 234.1L303.2 74.1L304.8 72.3C308.9 68.3 314.3 66.1 320 66.1zM384 456C370.7 456 360 466.7 360 480C360 493.3 370.7 504 384 504C397.3 504 408 493.3 408 480C408 466.7 397.3 456 384 456zM256 328C242.7 328 232 338.7 232 352C232 365.3 242.7 376 256 376C269.3 376 280 365.3 280 352C280 338.7 269.3 328 256 328zM352 200C338.7 200 328 210.7 328 224C328 237.3 338.7 248 352 248C365.3 248 376 237.3 376 224C376 210.7 365.3 200 352 200z"
												></path>
											</svg>
										{/if}
										{#if song[S.EXPLICIT]}
											<span class="ml-1 text-xs text-red-400">E</span>
										{/if}
										{#if song[S.DUO]}
											<span class="ml-1 text-xs text-blue-400">Duet</span>
										{/if}
									</div>
									<div class="truncate text-sm text-gray-400">
										{song[S.ARTIST]}
										{#if song[S.YEAR]}
											<span class="text-gray-600">· {song[S.YEAR]}</span>
										{/if}
									</div>
								</div>
								{@render requestButton(song[S.TITLE], song[S.ARTIST])}
							</div>
						{/each}
					{/if}
				</div>
			</form>

			<!-- Pagination -->
			{#if totalPages > 1}
				<div class="flex items-center justify-between border-t border-gray-800 px-4 py-2">
					<button
						onclick={() => (page = Math.max(0, currentPage - 1))}
						disabled={currentPage === 0}
						class="rounded bg-gray-800 px-3 py-1 text-sm disabled:opacity-40"
					>
						&larr; Prev
					</button>
					<span class="text-sm text-gray-400">
						{currentPage + 1} / {totalPages}
					</span>
					<button
						onclick={() => (page = Math.min(totalPages - 1, currentPage + 1))}
						disabled={currentPage >= totalPages - 1}
						class="rounded bg-gray-800 px-3 py-1 text-sm disabled:opacity-40"
					>
						Next &rarr;
					</button>
				</div>
			{/if}
		{/if}
		{#if kiosk}
			<KioskPrompt bind:this={kioskPrompt} />
		{:else}
			<!-- Requests Dialog -->
			<dialog
				bind:this={requestsDialog}
				class="m-4 w-[calc(100vw-2rem)] max-w-md rounded-lg border border-gray-700 bg-gray-900 p-4 backdrop:bg-black/50 sm:m-auto sm:w-full sm:p-6"
			>
				<div class="mb-4 flex items-center justify-between">
					<h2 class="text-lg font-semibold">Your Requests</h2>
					<button
						onclick={closeRequestsDialog}
						class="p-1 text-gray-400 hover:text-gray-200"
						aria-label="Close dialog"
					>
						<svg
							xmlns="http://www.w3.org/2000/svg"
							fill="none"
							viewBox="0 0 24 24"
							stroke-width="1.5"
							stroke="currentColor"
							class="size-6"
						>
							<path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"></path>
						</svg>
					</button>
				</div>

				{#if data.requests.length === 0}
					<p class="text-gray-400">No requests yet</p>
				{:else}
					<div class="max-h-80 space-y-3 overflow-y-auto">
						{#each data.requests as request (request.id)}
							<div class="rounded-lg bg-gray-800 p-3">
								<div class="font-medium">{request.title}</div>
								<div class="text-sm text-gray-400">{request.artist}</div>
								<div class="mt-1 text-xs text-gray-500">
									Requested at {formatTime(request.createdAt)}
									{#if request.declined}<span class="text-amber-300">
											· Declined by host
										</span>{:else if waits}<span class="text-purple-300">
											· {waits[request.id] ?? 'Removed'}
										</span>{/if}
								</div>
							</div>
						{/each}
					</div>
				{/if}

				<div class="mt-4 flex justify-end">
					<button
						onclick={closeRequestsDialog}
						class="rounded bg-gray-700 px-4 py-2 text-sm hover:bg-gray-600"
					>
						Close
					</button>
				</div>
			</dialog>
		{/if}

		{#if activePickerList}
			<RandomPickerDialog
				title={pickerTitle}
				items={pickerItems}
				pickedLabel={pickerPickedLabel}
				onCancel={() => (activePickerList = null)}
				onPick={handleRandomPick}
			/>
		{/if}
	{/if}
</div>
