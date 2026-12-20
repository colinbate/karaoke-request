<script lang="ts">
	import { explicitLookup, explicitTracks } from '#lib/moderation.ts';
	import type { Assessment } from '#lib/server/suitability.ts';
	import { findLyrics, lyricsSearchUrl, type Lyrics } from '#lib/lyrics.ts';
	import HostDialog from './host-dialog.svelte';
	import ConfirmAction from './confirm-action.svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { SvelteMap } from 'svelte/reactivity';
	import { onMount, tick } from 'svelte';
	import type { PageData, PageProps } from './$types';
	import { guestArrivals } from '#lib/request-alerts.ts';
	import { singerKey } from '#lib/rotation.ts';
	import { createQueuePoller } from '#lib/queue-poller.ts';
	import EventStatus from '#lib/comp/event-status.svelte';
	import { createSongSearch } from '#lib/song-search.ts';
	import { S, type Song } from '#lib/types.ts';
	import { randomListBadgeLabel, type RandomListItem } from '#lib/random-lists.ts';
	import {
		DISPLAY_CHANNEL_NAME,
		toggleSlide,
		defaultDisplayColors,
		displayBackground,
		type DisplayColors,
		type DisplayMessage,
		createDisplayState,
		displayStateKey,
		isDisplayState,
		type DisplayPatch,
		type DisplayState,
		type DisplayUpNext,
	} from '#lib/display.ts';
	import RotationLimits from './rotation-limits.svelte';
	import SingerRotation from './singer-rotation.svelte';
	import PendingQueue from './pending-queue.svelte';
	import IntermissionSettings from './intermission-settings.svelte';
	import BackgroundMusic from './background-music.svelte';
	import CopyText from './copy-text.svelte';
	import {
		Ban,
		SearchCheck,
		ChevronRight,
		CircleCheckBig,
		Image as ImageIcon,
		ListMusic,
		ListStart,
		Palette,
		Plus,
		RefreshCw,
		Settings,
		Trash2,
		SquareArrowOutUpRight,
		X,
	} from '@lucide/svelte';

	let { data }: PageProps = $props();
	let queueStale = $state(false);
	let colorDialog: HTMLDialogElement;
	let draftColors = $state<DisplayColors>([...defaultDisplayColors]);
	let savingColors = $state(false);
	let colorError = $state('');

	function openColors() {
		draftColors = [...(data.eventinfo.displayColors ?? defaultDisplayColors)];
		colorError = '';
		colorDialog.showModal();
	}

	function sendColors(colors: DisplayColors) {
		channel?.postMessage({
			type: 'display:colors',
			eventCode: data.eventinfo.code,
			colors: [...colors],
			at: Date.now(),
		} satisfies DisplayMessage);
	}

	const saveColors: SubmitFunction = () => {
		savingColors = true;
		colorError = '';
		const colors: DisplayColors = [...draftColors];
		return async ({ result }) => {
			savingColors = false;
			if (result.type !== 'success') {
				colorError = 'Could not save display colors. Please try again.';
				return;
			}
			data = { ...data, eventinfo: { ...data.eventinfo, displayColors: colors } };
			sendColors(colors);
			colorDialog.close();
			await queuePoller?.refresh();
		};
	};

	let actionError = $state('');
	let queuePoller: ReturnType<typeof createQueuePoller<PageData>> | undefined;

	const enhanceQueue: SubmitFunction = async ({ formData, cancel }) => {
		if (formData.get('status') === 'removed') {
			const declining = formData.has('decline');
			const req = [...data.pending, ...data.deferred].find(
				(row) => row.id === Number(formData.get('id'))
			);

			if (
				!req ||
				!(await (declining ? declineConfirmation : confirmation).ask(
					declining
						? `Decline “${req.title}” for ${req.name}?`
						: req.title
							? `Remove “${req.title}”${req.name ? ' for ' + req.name : ''}?`
							: `Remove this turn for ${req.name}?`,
					declining
						? req.sessionId.startsWith('kiosk:')
							? 'This kiosk request will be removed. Please let the singer know in person.'
							: 'The singer will see a notice on their request page asking them to choose another song.'
						: 'This removes the turn from the queue without counting a performance.'
				))
			) {
				cancel();
				return;
			}
		}
		actionError = '';
		return async ({ result, update }) => {
			if (result.type === 'error') {
				actionError = 'Could not confirm that change. Check the queue before trying again.';
				await queuePoller?.refresh();
				return;
			}

			if (result.type === 'failure' || (result.type === 'success' && result.data?.error)) {
				actionError =
					typeof result.data?.error === 'string'
						? result.data.error
						: 'Could not save that change.';

				return;
			}
			await update({ invalidateAll: false, reset: false });
			if (result.type === 'success') {
				await queuePoller?.refresh();
			}
		};
	};

	type ManualSong = {
		title: string;
		artist: string;
	};

	const fallbackDisplayState = $derived(createDisplayState(data.eventinfo.code, data.requestUrl));
	let storedDisplayState = $state<DisplayState | null>(null);
	let channel: BroadcastChannel | null = null;
	let songs: Song[] = $state.raw([]);
	const hideExplicit = $derived(data.eventinfo.hideExplicit);
	const isExplicit = $derived(explicitLookup(explicitTracks(songs)));
	const searchSongs = $derived(
		createSongSearch(hideExplicit ? songs.filter((song) => !song[S.EXPLICIT]) : songs)
	);
	let manualName = $state('');
	let manualSearch = $state('');
	let selectedManualSong = $state<ManualSong | null>(null);
	let rotation: SingerRotation;
	let turnDialog: HTMLDialogElement;
	let editing = $state<PageData['done'][number] | null>(null);
	let savingTurn = $state(false);
	let turnError = $state('');
	let displayOpen = $state(true);
	let unread = $state<number[]>([]);
	const arrivals = $derived(
		[...data.pending, ...data.deferred].filter((row) => unread.includes(row.id))
	);
	const soon = $derived(data.pending.slice(0, 3).filter((row) => unread.includes(row.id)));
	const bySinger = $derived(new Map(data.singers.map((row) => [singerKey(row.name), row])));
	function reviewArrival(id: number) {
		jumpToRequest(id);
		unread = unread.filter((value) => value !== id);
	}
	let completedOpen = $state(false);
	let selectedManualListId = $state<number | null>(null);
	let displayListMenuOpen = $state(false);
	const slides = [
		{ mode: 'promotion', label: 'QR promo' },
		{ mode: 'break', label: 'Intermission' },
	] as const;
	let settingsDialog: HostDialog;
	let listsDialog: HostDialog;

	const displayState = $derived(storedDisplayState ?? fallbackDisplayState);
	const activeListCount = $derived(data.randomLists.filter((list) => list.active).length);
	const currentSingers = $derived(data.singers.map((singer) => singer.name));
	async function refreshQueue() {
		await queuePoller?.refresh();
	}
	function jumpToRequest(id: number) {
		const row = document.getElementById(`request-${id}`);
		row?.focus({ preventScroll: true });
		row?.scrollIntoView({ block: 'center' });
	}
	const showSingerChips = $derived(currentSingers.length > 0 && currentSingers.length <= 6);
	const activeManualList = $derived(
		data.adminSongLists.find((list) => list.id === selectedManualListId) ?? null
	);
	const manualSearchResults = $derived.by(() => {
		const query = manualSearch.trim();
		if (!query || selectedManualSong) {
			return [];
		}

		return searchSongs(query).slice(0, 6);
	});
	const manualTitle = $derived(selectedManualSong?.title ?? manualSearch.trim());
	const manualArtist = $derived(selectedManualSong?.artist ?? '');
	const canAddManualRequest = $derived(
		editing
			? editing.name
				? !!manualTitle
				: !!manualName.trim()
			: !!manualTitle || !!manualName.trim()
	);

	onMount(() => {
		const stored = localStorage.getItem(displayStateKey(data.eventinfo.code));
		if (stored) {
			try {
				const parsed: unknown = JSON.parse(stored);
				if (isDisplayState(parsed) && parsed.eventCode === data.eventinfo.code) {
					storedDisplayState = {
						...parsed,
						requestUrl: parsed.requestUrl || data.requestUrl,
						showLogo: parsed.showLogo ?? false,
						songList: parsed.songList ?? null,
					};
				}
			} catch (err) {
				console.error(err);
			}
		}

		fetch('/songs.json')
			.then((response) => response.json<Song[]>())
			.then((loadedSongs) => {
				songs = loadedSongs;
			})
			.catch((err: unknown) => console.error(err));

		channel = new BroadcastChannel(DISPLAY_CHANNEL_NAME);
		queuePoller = createQueuePoller<PageData>({
			url: () => resolve(`admin/${data.eventinfo.code}/queue`),
			onData: (next) => {
				if (next.eventinfo.code !== data.eventinfo.code) return;
				unread = guestArrivals(data, next, unread, next.eventinfo.code);
				if (
					next.eventinfo.hideExplicit &&
					displayState.songList?.songs.some((song) => isExplicit(song.title, song.artist))
				)
					clearSongList();
				data = next;
				const current = displayState.upNext;
				if (current?.requestId) {
					const song = [...next.pending, ...next.done].find((row) => row.id === current.requestId);
					if (!song) clearUpNext();
					else if (
						(song.name || 'Singer to be confirmed') !== current.singer ||
						song.title !== current.title ||
						song.artist !== current.artist
					)
						setUpNext(song);
				}
			},
			onStale: (stale) => (queueStale = stale),
			isActive: () => !document.hidden,
		});

		return () => {
			queuePoller?.stop();
			channel?.close();
		};
	});

	function resumeQueue() {
		if (!document.hidden) void queuePoller?.refresh();
	}

	function formatTime(dateStr: string) {
		const date = new Date(dateStr);
		return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	}

	function selectSinger(name: string) {
		manualName = name;
	}

	function selectSingerOption(event: Event) {
		const select = event.currentTarget;
		if (!(select instanceof HTMLSelectElement) || !select.value) {
			return;
		}

		selectSinger(select.value);
		select.value = '';
	}

	function formatSong(song: ManualSong) {
		return `${song.title} - ${song.artist}`;
	}

	function selectManualSong(song: Song) {
		const nextSong = { title: song[S.TITLE], artist: song[S.ARTIST] };
		selectedManualSong = nextSong;
		manualSearch = formatSong(nextSong);
	}

	function parseListSong(item: RandomListItem): ManualSong | null {
		try {
			const parsed: unknown = JSON.parse(item.value);
			if (
				Array.isArray(parsed) &&
				parsed.length === 2 &&
				typeof parsed[0] === 'string' &&
				typeof parsed[1] === 'string' &&
				parsed[0].trim() &&
				parsed[1].trim()
			) {
				return { title: parsed[0].trim(), artist: parsed[1].trim() };
			}
		} catch {
			return null;
		}

		return null;
	}

	function selectManualListSong(item: RandomListItem) {
		const song = parseListSong(item);
		if (!song) {
			return;
		}

		selectedManualSong = song;
		manualSearch = formatSong(song);
	}

	function updateManualSearch(event: Event) {
		const input = event.currentTarget;
		if (!(input instanceof HTMLInputElement)) {
			return;
		}

		manualSearch = input.value;
		if (selectedManualSong && input.value !== formatSong(selectedManualSong)) {
			selectedManualSong = null;
		}
	}

	function clearManualSong() {
		selectedManualSong = null;
		manualSearch = '';
	}

	let reviewDialog: HostDialog;
	let reviewing = $state<{ title: string; artist: string }>();
	let assessment = $state<Assessment>();
	let reviewError = $state('');
	const assessments = new SvelteMap<string, Assessment>();
	// Lyrics are only fetched when the host asks. 'none' means the lookup found no match.
	let lyrics = $state<Lyrics | 'loading' | 'none' | 'failed'>();
	const lyricsFound = new SvelteMap<string, Lyrics | 'none'>();

	async function showLyrics() {
		const selected = reviewing;
		if (!selected) return;
		const key = JSON.stringify([selected.title, selected.artist]);
		lyrics = 'loading';
		let found: Lyrics | 'none' | 'failed';
		try {
			found = (await findLyrics(selected.title, selected.artist)) ?? 'none';
			lyricsFound.set(key, found);
		} catch {
			found = 'failed';
		}
		if (reviewing === selected) lyrics = found;
	}

	const reviewRequest: SubmitFunction<{ assessment: Assessment }, { error: string }> = ({
		formData,
		cancel,
	}) => {
		const id = Number(formData.get('id'));
		const song = [...data.pending, ...data.deferred].find((row) => row.id === id);
		if (!song || !data.eventinfo.showSuitability) {
			cancel();
			return;
		}
		const key = JSON.stringify([song.title, song.artist]);
		reviewing = { title: song.title, artist: song.artist };
		const selected = reviewing;
		assessment = assessments.get(key);
		lyrics = lyricsFound.get(key);
		reviewError = '';
		reviewDialog.showModal();
		if (assessment) {
			cancel();
			return;
		}
		return ({ result }) => {
			if (result.type === 'success' && result.data?.assessment) {
				assessments.set(key, result.data.assessment);
				if (reviewing === selected) assessment = result.data.assessment;
			} else if (reviewing === selected) {
				reviewError =
					result.type === 'failure'
						? (result.data?.error ?? 'Could not assess this song.')
						: 'Could not reach the assessment service. Please try again.';
			}
		};
	};

	function randomRequestLabel(request: (typeof data.pending)[number] | (typeof data.done)[number]) {
		if (!request.fromRandomList || !request.randomListKind || !request.randomListTitle) {
			return null;
		}

		return randomListBadgeLabel(request.randomListKind, request.randomListTitle);
	}

	async function openTurn(row: PageData['done'][number] | null = null) {
		editing = row;
		manualName = '';
		clearManualSong();
		selectedManualListId = null;
		turnError = '';
		await tick();
		turnDialog.showModal();
		turnDialog.querySelector<HTMLInputElement>('input:not([type=hidden])')?.focus();
	}

	const saveTurn: SubmitFunction = ({ cancel }) => {
		if (!canAddManualRequest || savingTurn) {
			cancel();
			return;
		}
		savingTurn = true;
		turnError = '';
		return async ({ result }) => {
			if (result.type === 'success') {
				turnDialog.close();
				await refreshQueue();
				await tick();
				if (editing && typeof result.data?.id === 'number') jumpToRequest(result.data.id);
				else if (data.pending.length && data.pending[0].id === result.data?.id)
					jumpToRequest(data.pending[0].id);
			} else {
				turnError =
					result.type === 'failure' && typeof result.data?.error === 'string'
						? result.data.error
						: 'Could not confirm this turn. Check the running order.';
				await refreshQueue();
			}
			savingTurn = false;
		};
	};

	function persistDisplayState(nextState: DisplayState) {
		localStorage.setItem(displayStateKey(data.eventinfo.code), JSON.stringify(nextState));
	}

	function publishDisplayPatch(patch: DisplayPatch) {
		const at = Date.now();
		const nextState = {
			...displayState,
			...patch,
			eventCode: data.eventinfo.code,
			updatedAt: at,
		};
		storedDisplayState = nextState;
		persistDisplayState(nextState);
		channel?.postMessage({
			type: 'display:patch',
			eventCode: data.eventinfo.code,
			patch,
			at,
		});
	}

	function setUpNext(request: (typeof data.done)[number]) {
		const upNext: DisplayUpNext = {
			requestId: request.id,
			singer: request.name || 'Singer to be confirmed',
			title: request.title,
			artist: request.artist,
			randomLabel: randomRequestLabel(request) ?? undefined,
		};

		publishDisplayPatch({ upNext });
	}

	function clearUpNext() {
		publishDisplayPatch({ upNext: null });
	}

	function toggleRequestUrl() {
		publishDisplayPatch({ showRequestUrl: !displayState.showRequestUrl });
	}

	function toggleQr() {
		publishDisplayPatch({ showQr: !displayState.showQr });
	}

	function toggleLogo() {
		publishDisplayPatch({ showLogo: !displayState.showLogo });
	}

	function showSongList(listId: number) {
		const list = data.adminSongLists.find((item) => item.id === listId);
		if (!list) {
			return;
		}

		const songs = list.items
			.slice(0, 20)
			.map(parseListSong)
			.filter((song): song is ManualSong => song !== null);

		if (songs.length === 0) {
			return;
		}

		publishDisplayPatch({
			mode: 'idle',
			songList: {
				listId: list.id,
				title: list.title,
				songs,
			},
		});
		displayListMenuOpen = false;
	}

	function clearSongList() {
		publishDisplayPatch({ songList: null });
		displayListMenuOpen = false;
	}

	function toggleSongListControl() {
		if (displayState.songList) {
			if (displayState.mode === 'promotion' || displayState.mode === 'break') {
				publishDisplayPatch({ mode: 'idle' });
				return;
			}
			clearSongList();
			return;
		}

		displayListMenuOpen = !displayListMenuOpen;
	}

	function syncDisplay() {
		sendColors(data.eventinfo.displayColors ?? defaultDisplayColors);
		const at = Date.now();
		const nextState = {
			...displayState,
			eventCode: data.eventinfo.code,
			requestUrl: data.requestUrl,
			updatedAt: at,
		};
		storedDisplayState = nextState;
		persistDisplayState(nextState);
		channel?.postMessage({
			type: 'display:sync',
			eventCode: data.eventinfo.code,
			state: nextState,
			at,
		});
	}
	let confirmation: ConfirmAction;
	let declineConfirmation: ConfirmAction;
</script>

<ConfirmAction bind:this={confirmation} action="Remove turn" destructive />

<ConfirmAction bind:this={declineConfirmation} action="Decline request" destructive />

{#snippet explicitBadge(title: string, artist: string)}
	{#if isExplicit(title, artist)}
		<span class="rounded bg-amber-950 px-1.5 py-0.5 text-xs font-medium text-amber-300">
			Explicit
		</span>
	{/if}
{/snippet}

{#snippet reviewSong(req: PageData['done'][number], stacked = false)}
	{@const canDecline = !req.sessionId.startsWith('admin:')}
	{#if req.title && data.eventinfo.showSuitability}
		<div class={['flex shrink-0 gap-2', stacked && 'flex-col sm:flex-row']}>
			<form method="POST" action="?/assessSong" use:enhance={reviewRequest}>
				<button
					name="id"
					value={req.id}
					title="Check song suitability"
					aria-label={`Check suitability of ${req.title}`}
					aria-haspopup="dialog"
					class="grid size-8 place-items-center rounded bg-purple-950/60 text-purple-300 hover:bg-purple-900 hover:text-white"
				>
					<SearchCheck class="size-5" />
				</button>
			</form>
			{#if canDecline}
				<form method="POST" action="?/updateStatus" use:enhance={enhanceQueue}>
					<input type="hidden" name="id" value={req.id} />
					<input type="hidden" name="status" value="removed" />
					<button
						name="decline"
						value="yes"
						title="Decline request"
						aria-label={`Decline ${req.title} for ${req.name}`}
						class="grid size-8 place-items-center rounded text-rose-400 hover:bg-rose-950 hover:text-rose-200"
					>
						<Ban class="size-4" />
					</button>
				</form>
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet removeSong(req: PageData['done'][number])}
	<form method="POST" action="?/updateStatus" use:enhance={enhanceQueue}>
		<input type="hidden" name="status" value="removed" />
		<button
			name="id"
			value={req.id}
			aria-label={`Remove ${req.title || 'turn'}${req.name ? ' for ' + req.name : ''} without counting it`}
			title="Remove without counting"
			class="grid size-8 place-items-center rounded text-gray-400 hover:bg-red-950 hover:text-red-300"
		>
			<Trash2 class="size-4" />
		</button>
	</form>
{/snippet}

<svelte:window ononline={resumeQueue} />
<svelte:document onvisibilitychange={resumeQueue} />
<svelte:head><title>{data.eventinfo.name} - KJ Queue</title></svelte:head>

<div class="mx-auto flex h-dvh max-w-2xl flex-col overflow-hidden lg:max-w-6xl">
	<header class="shrink-0 border-b border-gray-800 px-4 py-3">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="min-w-0 flex-1 basis-40">
				<div class="flex items-center gap-3">
					<a href={resolve('admin')} aria-label="Back to admin">&larr;</a>
					<h1 class="truncate text-lg font-semibold">{data.eventinfo.name}</h1>
					<EventStatus event={data.eventinfo} />
				</div>
				<div class="mt-1 text-xs text-gray-500">
					Round {data.round} · {data.active} active · {data.pending.length} pending · {data.done
						.length} done
				</div>
			</div>
			<div class="flex shrink-0 items-center gap-2">
				<SingerRotation
					bind:this={rotation}
					singers={data.singers}
					deferred={data.deferred}
					refresh={refreshQueue}
					jump={jumpToRequest}
				>
					<RotationLimits
						event={data.eventinfo}
						closed={data.newcomersClosed}
						refresh={refreshQueue}
					/>
				</SingerRotation>
				<button
					type="button"
					aria-haspopup="dialog"
					onclick={() => {
						actionError = '';
						listsDialog.showModal();
					}}
					class="flex shrink-0 items-center gap-1.5 rounded border border-gray-700 px-2 py-1.5 text-sm text-gray-200 hover:bg-gray-800"
				>
					<ListMusic class="size-4" /> Lists
				</button>
				<button
					type="button"
					aria-label="Event settings"
					aria-haspopup="dialog"
					title="Event settings"
					onclick={() => {
						actionError = '';
						settingsDialog.showModal();
					}}
					class="grid size-[2.125rem] place-items-center rounded border border-gray-700 text-gray-300 hover:bg-gray-800 hover:text-white"
				>
					<Settings class="size-4" />
				</button>
			</div>
		</div>
		{#if queueStale}
			<p role="status" class="mt-2 text-sm text-amber-300">
				Queue updates interrupted. Showing the last loaded queue; retrying automatically.
			</p>
		{/if}
		{#if actionError}
			<p role="alert" class="mt-2 text-sm text-red-300">{actionError}</p>
		{/if}
	</header>

	<HostDialog bind:this={reviewDialog} title="Song suitability">
		{#if reviewing}
			<div class="space-y-4 p-4">
				<div class="wrap-anywhere">
					<h3 class="text-xl font-semibold">{reviewing.title}</h3>
					{#if reviewing.artist}<p class="text-gray-400">{reviewing.artist}</p>{/if}
					{#if isExplicit(reviewing.title, reviewing.artist)}
						<p class="mt-2 text-sm text-amber-300">Marked explicit in the catalog</p>
					{/if}
				</div>
				{#if reviewError}
					<p role="alert" class="text-sm text-amber-200">{reviewError}</p>
				{:else if assessment}
					<div role="status" class="space-y-4 text-sm">
						<section class="space-y-2 rounded-lg bg-gray-900 p-3">
							<h3 class="flex items-center justify-between gap-2 font-semibold">
								Audience
								<span
									class={[
										'rounded px-2 py-1',
										assessment.audience === 'All ages'
											? 'bg-emerald-950 text-emerald-200'
											: 'bg-amber-950 text-amber-200',
									]}
								>
									{assessment.audience}
								</span>
							</h3>
							<p class="leading-relaxed text-gray-200">{assessment.reason}</p>
						</section>
						<section class="space-y-2 rounded-lg bg-gray-900 p-3">
							<h3 class="flex items-center justify-between gap-2 font-semibold">
								Mood
								<span class="rounded bg-purple-950 px-2 py-1 text-purple-200">
									{assessment.mood}
								</span>
							</h3>
							<p class="leading-relaxed text-gray-200">{assessment.fit}</p>
						</section>
						<p class="text-xs text-gray-400">
							AI estimate based on song metadata. Check the lyrics if the exact version matters.
						</p>
					</div>
				{:else}
					<p role="status" class="animate-pulse py-4 text-sm text-purple-200">
						Assessing audience and mood…
					</p>
				{/if}
				<section class="space-y-3 border-t border-gray-800 pt-4 text-sm">
					<div class="flex flex-wrap items-center gap-2">
						{#if !lyrics || lyrics === 'failed'}
							<button
								type="button"
								class="rounded bg-gray-800 px-3 py-1.5 font-medium hover:bg-gray-700"
								onclick={showLyrics}
							>
								{lyrics ? 'Try lyrics again' : 'Show lyrics'}
							</button>
						{/if}
						<!-- eslint-disable svelte/no-navigation-without-resolve -- external site -->
						<a
							href={lyricsSearchUrl(reviewing.title, reviewing.artist)}
							target="_blank"
							rel="noopener noreferrer"
							class="rounded px-3 py-1.5 text-purple-300 underline hover:text-purple-200"
						>
							Search the web (new tab)
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</div>
					{#if lyrics === 'loading'}
						<p role="status" class="animate-pulse text-purple-200">Looking up lyrics…</p>
					{:else if lyrics === 'none'}
						<p role="status" class="text-amber-200">No lyrics found for this song.</p>
					{:else if lyrics === 'failed'}
						<p role="alert" class="text-amber-200">Could not reach the lyrics service.</p>
					{:else if lyrics}
						<div role="status" class="space-y-2">
							<p class="text-xs text-gray-400">
								Matched {lyrics.title}{lyrics.artist ? ` by ${lyrics.artist}` : ''} on LRCLIB. Crowd-sourced,
								so check the version.
							</p>
							<p
								class="rounded-lg bg-gray-900 p-3 leading-relaxed whitespace-pre-line text-gray-200"
							>
								{lyrics.text}
							</p>
						</div>
					{/if}
				</section>
			</div>
		{/if}
	</HostDialog>

	<HostDialog bind:this={settingsDialog} title="Event settings">
		<div class="divide-y divide-gray-800 px-4 text-sm">
			<form
				method="POST"
				action="?/setRequestsOpen"
				use:enhance={enhanceQueue}
				class="flex flex-wrap items-center justify-between gap-3 py-4"
			>
				<div>
					<h3 class="font-medium">Guest requests</h3>
					<p
						role="status"
						class={data.eventinfo.requestsOpen && !data.newcomersClosed
							? 'text-emerald-300'
							: 'text-amber-300'}
					>
						{!data.eventinfo.requestsOpen
							? 'Paused'
							: data.newcomersClosed
								? 'Existing singers only'
								: 'Open to everyone'}
					</p>
				</div>
				<button
					name="open"
					value={data.eventinfo.requestsOpen ? 'no' : 'yes'}
					class="rounded border border-gray-700 px-3 py-2 font-medium hover:bg-gray-800"
				>
					{data.eventinfo.requestsOpen ? 'Pause requests' : 'Open requests'}
				</button>
			</form>
			<form
				method="POST"
				action="?/setExplicitFilter"
				use:enhance={enhanceQueue}
				class="flex flex-wrap items-center justify-between gap-3 py-4"
			>
				<div>
					<h3 class="font-medium">Explicit songs</h3>
					<p role="status" class="text-gray-400">{hideExplicit ? 'Hidden' : 'Allowed'}</p>
				</div>
				<button
					name="hideExplicit"
					value={hideExplicit ? 'no' : 'yes'}
					class="rounded border border-gray-700 px-3 py-2 font-medium hover:bg-gray-800"
				>
					{hideExplicit ? 'Allow explicit songs' : 'Hide explicit songs'}
				</button>
			</form>
			<form
				method="POST"
				action="?/setSuitability"
				use:enhance={enhanceQueue}
				class="flex flex-wrap items-center justify-between gap-3 py-4"
			>
				<div>
					<h3 class="font-medium">Suitability and decline</h3>
					<p role="status" class="text-gray-400">
						{data.eventinfo.showSuitability ? 'Shown in the queue' : 'Hidden from the queue'}
					</p>
				</div>
				<button
					name="showSuitability"
					value={data.eventinfo.showSuitability ? 'no' : 'yes'}
					class="rounded border border-gray-700 px-3 py-2 font-medium hover:bg-gray-800"
				>
					{data.eventinfo.showSuitability ? 'Hide controls' : 'Show controls'}
				</button>
			</form>
		</div>
		{#if queueStale}<p role="status" class="px-4 pb-4 text-sm text-amber-300">
				Reconnecting. Settings may be out of date.
			</p>{/if}
		{#if actionError}<p role="alert" class="px-4 pb-4 text-sm text-red-300">{actionError}</p>{/if}
	</HostDialog>

	<HostDialog bind:this={listsDialog} title="Event lists">
		<div class="p-4">
			<div class="mb-3 flex items-center justify-between gap-3">
				<div class="text-sm text-gray-400">
					{activeListCount} active · {data.randomLists.filter((list) => list.featured).length} featured
				</div>
				<a
					href={resolve('admin/lists')}
					class="shrink-0 rounded bg-gray-800 px-3 py-1.5 text-sm text-gray-200 hover:bg-gray-700"
				>
					Manage lists
				</a>
			</div>

			<div class="space-y-2">
				<p class="mb-3 text-sm text-gray-400">
					Check a list to activate it for event tools. Feature a song list separately so guests can
					browse it on the request page. Empty lists stay hidden.
				</p>
				{#if actionError}<p role="alert" class="text-sm text-red-300">{actionError}</p>{/if}
				{#each data.randomLists as list (list.id)}
					<div class="flex items-stretch gap-2">
						<form
							method="POST"
							class="min-w-0 flex-1"
							action={list.active ? '?/unlinkList' : '?/linkList'}
							use:enhance={enhanceQueue}
						>
							<input type="hidden" name="listId" value={list.id} />
							<button
								type="submit"
								class={[
									'flex h-full w-full items-center gap-3 rounded border px-3 py-2 text-left transition-colors',
									list.active
										? 'border-purple-600 bg-purple-950/40'
										: 'border-gray-800 bg-gray-950/60 hover:bg-gray-800/70',
								]}
							>
								<span
									class={[
										'grid size-5 shrink-0 place-items-center rounded border',
										list.active ? 'border-purple-400 bg-purple-600' : 'border-gray-600',
									]}
									aria-hidden="true"
								>
									{#if list.active}
										<CircleCheckBig class="size-4" />
									{/if}
								</span>
								<span class="min-w-0 flex-1">
									<span class="block truncate text-sm font-medium">{list.title}</span>
									<span class="block truncate text-xs text-gray-500">
										{list.entryCount} entries · {list.kind === 'song' ? 'Songs' : 'Artists'}
										{#if list.adminOnly}
											· Admin only
										{/if}
									</span>
								</span>
							</button>
						</form>
						{#if list.kind === 'song' && !list.adminOnly}
							<form method="POST" action="?/setFeatured" use:enhance={enhanceQueue}>
								<input type="hidden" name="listId" value={list.id} />
								<button
									type="submit"
									name="featured"
									value={list.featured ? 'no' : 'yes'}
									aria-pressed={list.featured}
									aria-label={`Feature ${list.title} on the request page`}
									class={[
										'h-full w-24 rounded border text-sm font-medium',
										list.featured
											? 'border-purple-500 bg-purple-900 text-purple-100 hover:bg-purple-800'
											: 'border-gray-700 text-gray-300 hover:bg-gray-800',
									]}
								>
									{list.featured ? 'Featured' : 'Feature'}
								</button>
							</form>
						{/if}
					</div>
				{:else}
					<p
						class="rounded border border-gray-800 bg-gray-950/60 p-4 text-center text-sm text-gray-500"
					>
						No lists yet.
					</p>
				{/each}
			</div>
		</div>
	</HostDialog>

	<dialog
		bind:this={colorDialog}
		aria-labelledby="colors-heading"
		class="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-gray-700 bg-gray-900 p-5 text-gray-100 backdrop:bg-black/60"
		oncancel={(event) => {
			if (savingColors) event.preventDefault();
		}}
	>
		<form method="POST" action="?/saveDisplayColors" use:enhance={saveColors}>
			<fieldset disabled={savingColors} class="space-y-4">
				<legend id="colors-heading" class="mb-4 text-lg font-semibold">Display highlights</legend>
				<div
					class="aspect-video rounded-lg border border-white/10"
					style:background={displayBackground(draftColors)}
				></div>
				<div class="grid grid-cols-3 gap-3">
					{#each ['Top left', 'Top right', 'Bottom'] as label, i (label)}
						<label class="text-sm text-gray-300">
							{label}
							<input
								type="color"
								name="color"
								bind:value={draftColors[i]}
								class="mt-1 block h-11 w-full cursor-pointer rounded border border-gray-600 bg-gray-800 p-1"
							/>
						</label>
					{/each}
				</div>
				<div class="flex gap-2 text-sm">
					<button
						type="button"
						class="rounded bg-gray-800 px-3 py-2 hover:bg-gray-700"
						onclick={() => (draftColors = [...defaultDisplayColors])}
					>
						Restore defaults
					</button>
					<button
						type="button"
						class="rounded bg-gray-800 px-3 py-2 hover:bg-gray-700"
						onclick={() => (draftColors = ['#ff243c', '#00cd68', '#ffca43'])}
					>
						Christmas
					</button>
				</div>
				{#if colorError}<p role="alert" class="text-sm text-red-300">{colorError}</p>{/if}
				<div class="flex justify-end gap-2 border-t border-gray-800 pt-4">
					<button
						type="button"
						class="rounded px-3 py-2 hover:bg-gray-800"
						onclick={() => colorDialog.close()}
					>
						Cancel
					</button>
					<button
						class="rounded bg-purple-700 px-4 py-2 font-medium hover:bg-purple-600 disabled:opacity-60"
					>
						{savingColors ? 'Saving…' : 'Save colors'}
					</button>
				</div>
			</fieldset>
		</form>
	</dialog>

	<div class="flex min-h-0 flex-1 flex-col lg:flex-row-reverse">
		<section
			class={[
				'shrink-0 space-y-2 overflow-y-auto border-b border-gray-800 bg-gray-950/95 px-4 py-2 lg:block lg:w-96 lg:border-b-0 lg:border-l',
				displayOpen ? 'max-lg:max-h-[40dvh]' : 'hidden',
			]}
		>
			<div class="flex items-center justify-between gap-3">
				<div class="min-w-0">
					<div class="text-xs tracking-wide text-purple-300 uppercase">Display</div>
				</div>

				<div class="flex flex-wrap justify-end gap-2">
					<button
						type="button"
						onclick={openColors}
						aria-label="Display highlight colors"
						title="Display highlight colors"
						class="grid place-items-center rounded bg-gray-800 px-3 py-2 hover:bg-gray-700"
					>
						<Palette class="size-5" />
					</button>
					<button
						type="button"
						onclick={toggleQr}
						class="rounded bg-cyan-700 px-3 py-2 text-sm font-medium hover:bg-cyan-600"
					>
						{displayState.showQr ? 'Hide QR' : 'Show QR'}
					</button>
					<button
						type="button"
						onclick={toggleLogo}
						aria-label={displayState.showLogo ? 'Hide logo' : 'Show logo'}
						class={[
							'grid place-items-center rounded px-3 py-2 text-sm font-medium',
							displayState.showLogo
								? 'bg-fuchsia-700 hover:bg-fuchsia-600'
								: 'bg-gray-800 hover:bg-gray-700',
						]}
					>
						<ImageIcon class="size-5" />
					</button>
					<button
						type="button"
						onclick={toggleRequestUrl}
						class="rounded bg-gray-800 px-3 py-2 text-sm font-medium hover:bg-gray-700"
					>
						{displayState.showRequestUrl ? 'Hide URL' : 'Show URL'}
					</button>
					<button
						type="button"
						onclick={syncDisplay}
						aria-label="Sync"
						class="rounded bg-purple-700 px-3 py-2 text-sm font-medium hover:bg-purple-600"
					>
						<RefreshCw class="size-5" />
					</button>
					<a
						href={resolve(`display/${data.eventinfo.code}`)}
						target="_blank"
						rel="noreferrer"
						aria-label="Open"
						class="grid place-items-center rounded border border-gray-700 px-2 py-1 text-xs text-gray-300 hover:bg-gray-800"
					>
						<SquareArrowOutUpRight class="size-5" />
					</a>
				</div>
			</div>

			<div class="flex flex-wrap items-center justify-end gap-2">
				<span class="mr-auto text-xs text-gray-400">Full screen</span>
				{#each slides as slide (slide.mode)}
					{@const active = displayState.mode === slide.mode}
					<button
						type="button"
						aria-pressed={active}
						title={active ? 'Return to previous layout' : slide.label}
						class={[
							'flex items-center gap-1 rounded px-3 py-2 text-sm font-medium',
							active ? 'bg-purple-700 hover:bg-purple-600' : 'bg-gray-800 hover:bg-gray-700',
						]}
						onclick={() => publishDisplayPatch(toggleSlide(displayState.mode, slide.mode))}
					>
						{#if active}<X class="size-4" />{/if}
						{slide.label}
					</button>
				{/each}
				<IntermissionSettings
					eventCode={data.eventinfo.code}
					colors={data.eventinfo.displayColors}
					onChange={() => publishDisplayPatch({ intermissionRevision: Date.now() })}
				/>
				<div class="relative z-40">
					<button
						type="button"
						onclick={toggleSongListControl}
						aria-label={displayState.mode === 'idle' && displayState.songList
							? `Hide song list: ${displayState.songList.title}`
							: 'Choose a song list to display'}
						aria-expanded={displayListMenuOpen}
						title={displayState.mode === 'idle' && displayState.songList
							? `Hide ${displayState.songList.title}`
							: 'Show a song list'}
						class={[
							'grid place-items-center rounded px-3 py-2 text-sm font-medium',
							displayState.mode === 'idle' && displayState.songList
								? 'bg-amber-600 text-white hover:bg-amber-500'
								: displayListMenuOpen
									? 'bg-gray-700 text-white'
									: 'bg-gray-800 hover:bg-gray-700',
						]}
					>
						<ListMusic class="size-5" />
					</button>

					{#if displayListMenuOpen}
						<button
							type="button"
							aria-label="Close song list menu"
							class="fixed inset-0 z-[-1] cursor-default"
							onclick={() => (displayListMenuOpen = false)}
						></button>
						<div
							class="absolute top-full right-0 mt-2 w-64 overflow-hidden rounded-lg border border-gray-700 bg-gray-950 shadow-xl shadow-black/50"
						>
							<div class="border-b border-gray-800 px-3 py-2">
								<div class="text-xs font-medium text-gray-200">Show song inspiration</div>
								<div class="text-[0.7rem] text-gray-500">Choose an event list</div>
							</div>
							<div class="max-h-56 overflow-y-auto p-1">
								{#each data.adminSongLists as list (list.id)}
									<button
										type="button"
										onclick={() => showSongList(list.id)}
										class="flex w-full items-center justify-between gap-3 rounded px-2 py-2 text-left text-sm hover:bg-gray-800"
									>
										<span class="truncate">{list.title}</span>
										<span class="shrink-0 text-xs text-gray-500">
											{Math.min(list.items.length, 20)}
										</span>
									</button>
								{:else}
									<div class="px-3 py-4 text-center text-xs text-gray-500">
										Assign a song list to this event first.
									</div>
								{/each}
							</div>
						</div>
					{/if}
				</div>
			</div>

			<div
				class="flex items-center gap-3 rounded border border-gray-800 bg-gray-900/70 px-3 py-1.5"
			>
				<span class="shrink-0 text-xs tracking-wide text-gray-400 uppercase">Up next</span>
				{#if displayState.upNext}
					{@const next = displayState.upNext}
					<div class="min-w-0 flex-1 text-sm">
						<div class="truncate font-medium">{next.singer}</div>
						{#if next.title}
							<div class="truncate text-gray-400">
								{next.title}{next.artist ? ' · ' + next.artist : ''}
							</div>
						{/if}
					</div>
					<button
						type="button"
						onclick={clearUpNext}
						class="rounded bg-gray-800 px-2 py-1 text-xs text-gray-300 hover:bg-gray-700"
					>
						Clear
					</button>
				{:else}
					<span class="text-sm text-gray-500">Nothing set</span>
				{/if}
			</div>
		</section>

		<div class="flex min-h-0 min-w-0 flex-1 flex-col">
			<div class="flex items-center justify-between gap-2 border-b border-gray-800 px-4 py-3">
				<h2 class="text-lg font-semibold">Running order</h2>
				<div class="flex items-center gap-2">
					<button
						type="button"
						class="rounded bg-gray-800 px-2 py-2 text-sm lg:hidden"
						aria-expanded={displayOpen}
						onclick={() => (displayOpen = !displayOpen)}
					>
						Display
					</button>
					<button
						type="button"
						onclick={() => openTurn()}
						disabled={savingTurn}
						class="flex items-center gap-1 rounded bg-purple-700 px-3 py-2 text-sm font-medium hover:bg-purple-600"
					>
						<Plus class="size-4" />Add turn
					</button>
				</div>
			</div>
			<div aria-live="polite">
				{#if arrivals.length}
					{@const first = arrivals[0]}
					<div
						class={[
							'flex items-center gap-2 border-b px-4 py-2 text-sm',
							soon.length
								? 'border-cyan-800 bg-cyan-950 text-cyan-100'
								: 'border-gray-800 bg-gray-900 text-gray-300',
						]}
					>
						<button
							type="button"
							class="min-w-0 flex-1 text-left hover:underline"
							onclick={() => reviewArrival(first.id)}
						>
							<span class="font-semibold">
								{arrivals.length} new guest {arrivals.length === 1 ? 'request' : 'requests'}
							</span>{#if soon.length}
								· {soon.length} in the next 3{/if}
							<span class="block truncate">{first.name} · {first.title} →</span>
						</button>
						<button
							type="button"
							onclick={() => (unread = [])}
							class="rounded px-2 py-2 text-xs hover:bg-white/10"
						>
							Mark all seen
						</button>
					</div>
				{/if}
			</div>

			<dialog
				bind:this={turnDialog}
				aria-labelledby="turn-title"
				class="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-gray-700 bg-gray-950 p-5 text-gray-100 backdrop:bg-black/70"
			>
				<div class="mb-4 flex items-center justify-between">
					<h2 id="turn-title" class="text-lg font-semibold">
						{editing ? (editing.name ? 'Add song' : 'Assign singer') : 'Add turn'}
					</h2>
					<button
						type="button"
						aria-label="Close"
						onclick={() => turnDialog.close()}
						class="rounded p-2 hover:bg-gray-800"
					>
						<X class="size-5" />
					</button>
				</div>
				<form method="POST" action="?/manualRequest" use:enhance={saveTurn} class="space-y-3">
					{#if editing}
						<input type="hidden" name="id" value={editing.id} />
						<input type="hidden" name="originalStatus" value={editing.status} />
						<input type="hidden" name="missing" value={editing.name ? 'song' : 'singer'} />
						<p class="text-sm wrap-anywhere text-purple-200">
							{editing.name || editing.title + (editing.artist ? ' · ' + editing.artist : '')}
						</p>
					{:else}
						<p class="text-sm text-gray-400">
							Enter a singer, a song title, or both. You can fill in the rest later.
						</p>
					{/if}
					<input type="hidden" name="title" value={manualTitle} />
					<input type="hidden" name="artist" value={manualArtist} />

					{#if !editing?.name}
						<label class="block">
							<span class="mb-1 block text-xs text-gray-400">Singer</span>
							<div
								class={currentSingers.length > 6
									? 'grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]'
									: ''}
							>
								<input
									name="name"
									type="text"
									data-1p-ignore
									bind:value={manualName}
									autocomplete="off"
									placeholder="Who is singing?"
									class="w-full rounded border-gray-700 bg-gray-800 text-sm placeholder-gray-500 focus:border-purple-500 focus:ring-purple-500"
								/>
								{#if currentSingers.length > 6}
									<select
										aria-label="Current singers"
										onchange={selectSingerOption}
										class="rounded border-gray-700 bg-gray-800 text-sm text-gray-200 focus:border-purple-500 focus:ring-purple-500"
									>
										<option value="">Current singers</option>
										{#each currentSingers as singer (singer.toLowerCase())}
											<option value={singer}>{singer}</option>
										{/each}
									</select>
								{/if}
							</div>
						</label>
						{#if showSingerChips}
							<div class="flex flex-wrap gap-2">
								{#each currentSingers as singer (singer.toLowerCase())}
									<button
										type="button"
										onclick={() => selectSinger(singer)}
										class={[
											'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
											manualName.trim().toLowerCase() === singer.toLowerCase()
												? 'border-purple-500 bg-purple-700 text-white'
												: 'border-gray-700 bg-gray-800 text-gray-300 hover:bg-gray-700',
										]}
									>
										{singer}
									</button>
								{/each}
							</div>
						{/if}
					{/if}
					{#if !editing?.title}
						<div class="relative">
							<label class="block">
								<span class="mb-1 block text-xs text-gray-400">Song title</span>
								<div class="flex gap-2">
									<input
										type="search"
										value={manualSearch}
										oninput={updateManualSearch}
										autocomplete="off"
										placeholder="Type a title, artist, or both"
										class="min-w-0 flex-1 rounded border-gray-700 bg-gray-800 text-sm placeholder-gray-500 focus:border-purple-500 focus:ring-purple-500"
									/>
									{#if selectedManualSong}
										<button
											type="button"
											onclick={clearManualSong}
											aria-label="Clear selected song"
											class="grid size-10 shrink-0 place-items-center rounded bg-gray-800 text-gray-300 hover:bg-gray-700"
										>
											<X class="size-5" />
										</button>
									{/if}
								</div>
							</label>

							{#if !selectedManualSong}
								<p class="mt-1 text-xs text-gray-400">
									Save the title as typed, or pick a match to include the artist.
								</p>
							{/if}
							{#if manualSearchResults.length > 0}
								<div
									class="mt-2 max-h-36 w-full overflow-y-auto rounded-lg border border-gray-700 bg-gray-950 shadow-xl shadow-black/40"
								>
									{#each manualSearchResults as song (song[S.TITLE] + song[S.ARTIST])}
										<button
											type="button"
											onclick={() => selectManualSong(song)}
											class="block w-full border-b border-gray-800 px-3 py-2 text-left last:border-b-0 hover:bg-gray-900"
										>
											<span class="block truncate text-sm font-medium">{song[S.TITLE]}</span>
											<span class="block truncate text-xs text-gray-500">{song[S.ARTIST]}</span>
										</button>
									{/each}
								</div>
							{/if}
						</div>

						{#if data.adminSongLists.length > 0}
							<div class="rounded border border-gray-800 bg-gray-950/50 p-3">
								<div class="mb-2 flex items-center gap-2">
									<select
										aria-label="Active song list"
										value={activeManualList?.id ?? ''}
										onchange={(event) => {
											const select = event.currentTarget;
											if (select instanceof HTMLSelectElement) {
												selectedManualListId = select.value ? Number(select.value) : null;
											}
										}}
										class="min-w-0 flex-1 rounded border-gray-700 bg-gray-800 text-sm text-gray-200 focus:border-purple-500 focus:ring-purple-500"
									>
										<option value="">Choose a list</option>
										{#each data.adminSongLists as list (list.id)}
											<option value={list.id}>{list.title}</option>
										{/each}
									</select>
									{#if activeManualList}
										<span class="shrink-0 text-xs text-gray-500">
											{activeManualList.items.length} songs
										</span>
									{/if}
								</div>
								{#if activeManualList}
									<div class="max-h-40 space-y-1 overflow-y-auto pr-1">
										{#each activeManualList.items as item, i (i)}
											<button
												type="button"
												onclick={() => selectManualListSong(item)}
												class="flex w-full flex-col rounded px-2 py-1.5 text-left hover:bg-gray-800"
											>
												<span class="flex justify-between">
													<span class="block truncate text-sm font-medium">{item.label}</span>
													<span class="text-sm font-medium text-gray-500">{i}</span>
												</span>
												{#if item.detail}
													<span class="block truncate text-xs text-gray-500">{item.detail}</span>
												{/if}
											</button>
										{/each}
									</div>
								{/if}
							</div>
						{/if}

						{#if selectedManualSong}
							<div class="rounded border border-purple-900/60 bg-purple-950/30 px-3 py-2 text-sm">
								<div class="truncate font-medium">{selectedManualSong.title}</div>
								<div class="truncate text-xs text-purple-200/70">{selectedManualSong.artist}</div>
							</div>
						{/if}
					{/if}
					{#if turnError}<p role="alert" class="text-sm text-red-300">{turnError}</p>{/if}
					<div class="flex flex-wrap gap-2">
						<button
							type="submit"
							disabled={!canAddManualRequest || savingTurn}
							class="flex-1 rounded bg-purple-700 px-3 py-2 text-sm font-medium hover:bg-purple-600 disabled:opacity-45"
						>
							{editing ? 'Save' : 'Add to queue'}
						</button>
						{#if !editing || !editing.name}
							<button
								type="submit"
								name="placement"
								value={editing ? 'complete' : 'first'}
								disabled={!canAddManualRequest || savingTurn}
								class="flex-1 rounded bg-emerald-800 px-3 py-2 text-sm font-medium hover:bg-emerald-700 disabled:opacity-45"
							>
								{editing ? 'Assign & finish' : 'Singing now'}
							</button>
						{/if}
					</div>
					{#if !editing}<p class="text-xs text-gray-400">
							Singing now puts this turn first. Mark it done when they finish.
						</p>{/if}
				</form>
			</dialog>
			<div
				class="min-h-0 flex-1 [scrollbar-width:thin] [scrollbar-color:oklch(49.6%_0.265_301.924/0.3)_transparent] [scrollbar-gutter:stable] overflow-y-auto pt-1 pr-1.5 pb-4 pl-4"
			>
				{#if data.pending.length === 0}
					<p class="rounded border border-gray-800 bg-gray-900/60 p-4 text-sm text-gray-500">
						No upcoming turns. Use Add turn to enter a singer or song.
					</p>
				{:else}
					<PendingQueue pending={data.pending} refresh={refreshQueue}>
						{#snippet children(req)}
							{@const randomLabel = randomRequestLabel(req)}

							{@const singer = bySinger.get(singerKey(req.name))}
							<div class="min-w-0 flex-1">
								<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
									{#if req.name}
										<button
											type="button"
											aria-label={`Manage ${req.name} in rotation`}
											title="Manage singer"
											onclick={() => rotation.showSinger(req.name)}
											class="text-left font-semibold wrap-anywhere underline decoration-gray-600 underline-offset-4 hover:text-purple-300"
										>
											{req.name}
										</button>
									{:else}
										<button
											type="button"
											onclick={() => openTurn(req)}
											class="rounded bg-amber-950 px-2 py-1 text-sm font-medium text-amber-200 hover:bg-amber-900"
										>
											Assign singer
										</button>
									{/if}
									{#if unread.includes(req.id)}
										<button
											type="button"
											title="Mark seen"
											onclick={() => (unread = unread.filter((id) => id !== req.id))}
											class="rounded bg-cyan-900 px-1.5 py-0.5 text-xs font-medium text-cyan-100"
										>
											New
										</button>
									{/if}
									{#if randomLabel}<span
											class="rounded bg-purple-950 px-1.5 py-0.5 text-xs text-purple-200"
										>
											{randomLabel}
										</span>{/if}
								</div>
								{#if req.title}
									<p class="my-1 text-sm wrap-anywhere text-gray-200">
										{@render explicitBadge(req.title, req.artist)}
										{req.title}{#if req.artist}
											<span class="ml-1 text-gray-400">· {req.artist}</span>{/if}
									</p>
								{:else}
									<button
										type="button"
										class="my-1 rounded px-1 py-1 text-sm text-cyan-300 hover:bg-cyan-950"
										onclick={() => openTurn(req)}
									>
										+ Add song
									</button>
								{/if}
								<p class="text-xs text-gray-400">
									<span class="text-purple-300">{req.wait}</span>
									{#if singer}
										· {singer.count} sung{#if singer.pendingCount > 1}
											· {singer.pendingCount} queued{/if}{/if}
									· {formatTime(req.createdAt)}
								</p>
							</div>

							{@render reviewSong(req, true)}
							<div class="grid shrink-0 grid-cols-2 content-start gap-2 sm:flex">
								{@render removeSong(req)}
								<CopyText text={req.artist ? `${req.title} ${req.artist}` : req.title} />
								<button
									type="button"
									disabled={!req.head}
									title={req.head ? 'Up Next' : 'Play earlier songs first'}
									aria-label="Up Next"
									onclick={() => setUpNext(req)}
									class="grid size-8 place-items-center rounded bg-purple-700 text-sm font-medium hover:bg-purple-600 disabled:opacity-30"
								>
									<ListStart class="size-5" />
								</button>
								<form
									method="POST"
									action="?/updateStatus"
									use:enhance={enhanceQueue}
									class="w-8 min-w-0"
								>
									<input type="hidden" name="status" value="done" />
									<button
										type="submit"
										disabled={!req.head || !req.name}
										title={!req.name
											? 'Assign a singer before finishing'
											: req.head
												? 'Done'
												: 'Play earlier songs first'}
										aria-label="Done"
										name="id"
										value={req.id}
										class="grid size-8 w-full place-items-center rounded bg-green-700 text-sm font-medium hover:bg-green-600 disabled:opacity-30"
									>
										<CircleCheckBig class="size-5" />
									</button>
								</form>
							</div>
						{/snippet}
					</PendingQueue>
				{/if}

				{#if data.deferred.length}
					<section class="mt-6 space-y-2">
						<h2 class="font-semibold text-amber-200">Deferred ({data.deferred.length})</h2>
						{#each data.deferred as song (song.id)}
							<article
								tabindex="-1"
								id={`request-${song.id}`}
								class="rounded-lg border border-amber-900 bg-amber-950/20 p-3 text-sm"
							>
								<div class="flex items-center gap-2">
									<div class="min-w-0 flex-1">
										<p class="truncate font-medium">
											<button
												type="button"
												class="underline decoration-gray-600 underline-offset-4 hover:text-purple-300"
												onclick={() => rotation.showSinger(song.name)}
											>
												{song.name}
											</button>
											· {@render explicitBadge(song.title, song.artist)}
											{song.title || 'Song not listed'}
										</p>
										{#if song.artist}<p class="truncate text-xs text-gray-400">
												{song.artist}
											</p>{:else if !song.title}<button
												type="button"
												onclick={() => openTurn(song)}
												class="text-cyan-300"
											>
												Add song
											</button>{/if}
										{#if unread.includes(song.id)}<span class="text-xs text-cyan-300">
												New request
											</span>{/if}
									</div>
									{@render reviewSong(song)}
									{@render removeSong(song)}
								</div>
								{#if song.head}
									<p class="mt-1 text-xs text-amber-200">
										{song.grace
											? 'Grace until ' + formatTime(song.until)
											: 'Grace ended · Waiting for host'}
									</p>
								{/if}
							</article>
						{/each}
					</section>
				{/if}
				<section class="mt-6">
					<button
						type="button"
						onclick={() => (completedOpen = !completedOpen)}
						aria-expanded={completedOpen}
						class="mb-3 flex w-full items-center justify-between gap-3 rounded px-1 py-1 text-left hover:bg-gray-900/70"
					>
						<h2 class="text-sm font-medium tracking-wide text-gray-400 uppercase">
							Completed ({data.done.length})
						</h2>

						<ChevronRight
							class="size-5 text-gray-500 transition-transform {completedOpen ? 'rotate-90' : ''}"
						/>
					</button>

					{#if completedOpen}
						{#if data.done.length === 0}
							<p class="text-sm text-gray-600">None yet</p>
						{:else}
							<div class="space-y-2">
								{#each data.done as req (req.id)}
									{@const randomLabel = randomRequestLabel(req)}
									<article class="flex items-center gap-2 rounded bg-gray-900/60 p-2 text-sm">
										<div class="min-w-0 flex-1">
											<div class="flex min-w-0 items-center gap-2">
												{#if req.title}
													<div class="truncate text-gray-300">{req.title}</div>
												{:else}
													<button
														type="button"
														class="text-cyan-300 hover:underline"
														onclick={() => openTurn(req)}
													>
														+ Add song
													</button>
												{/if}
												{#if randomLabel}
													<span
														class="shrink-0 rounded bg-cyan-950 px-1.5 py-0.5 text-[0.6rem] font-medium text-cyan-100"
													>
														{randomLabel}
													</span>
												{/if}
											</div>
											<div class="truncate text-xs text-gray-500">
												{req.artist ? req.artist + ' · ' : ''}{req.name}
											</div>
										</div>
										<form method="POST" action="?/updateStatus" use:enhance={enhanceQueue}>
											<input type="hidden" name="status" value="pending" />
											<button
												type="submit"
												name="id"
												value={req.id}
												class="rounded bg-gray-800 px-2 py-1 text-xs text-gray-300 hover:bg-gray-700"
											>
												Undo
											</button>
										</form>
									</article>
								{/each}
							</div>
						{/if}
					{/if}
				</section>
			</div>
		</div>
	</div>
	{#key JSON.stringify([data.eventinfo.code, data.eventinfo.musicUrl])}
		<BackgroundMusic
			eventCode={data.eventinfo.code}
			musicUrl={data.eventinfo.musicUrl}
			onSaved={(musicUrl) => {
				data = { ...data, eventinfo: { ...data.eventinfo, musicUrl } };
				void queuePoller?.refresh();
			}}
		/>
	{/key}
</div>
