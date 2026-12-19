<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import ConfirmAction from './confirm-action.svelte';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { Star, Pencil, X, ArrowRight, Users } from '@lucide/svelte';
	import { singerKey } from '$lib/rotation';
	import type { PageData } from './$types';

	let {
		singers,
		deferred,
		refresh,
		jump,
		children,
	}: {
		singers: PageData['singers'];
		deferred: PageData['deferred'];
		refresh: () => Promise<void>;
		jump: (id: number) => void;
		children: Snippet;
	} = $props();

	let dialog: HTMLDialogElement;
	let editor: HTMLDialogElement;
	let source = $state('');
	let previous = $state(0);
	let count = $state<number | undefined>(0);
	let renamed = $state('');
	let target = $state('');
	let editError = $state('');
	const others = $derived(
		singers
			.filter((s) => singerKey(s.name) !== singerKey(source))
			.sort((a, b) => a.name.localeCompare(b.name))
	);

	const edit: SubmitFunction = async ({ formData, cancel }) => {
		const merge = formData.get('op') === 'merge';
		const destination = merge ? target : formData.get('op') === 'count' ? source : renamed.trim();
		if (
			busy ||
			!destination ||
			(merge &&
				!(await confirmation.ask(
					`Merge ${source} into ${destination}?`,
					'This combines both singers’ requests and song counts. You can’t undo this merge.'
				)))
		) {
			cancel();
			return;
		}
		busy = true;
		editError = '';
		return async ({ result }) => {
			if (result.type === 'success') {
				editor.close();
			} else {
				editError =
					result.type === 'failure' && typeof result.data?.error === 'string'
						? result.data.error
						: 'Could not confirm the change. Check the rotation.';
			}
			await refresh();
			busy = false;
		};
	};

	export async function showSinger(singer: string) {
		regulars = false;
		message = error = '';
		await tick();
		dialog.showModal();
		const row = document.getElementById('rotation-' + encodeURIComponent(singerKey(singer)));
		row?.focus({ preventScroll: true });
		row?.scrollIntoView({ block: 'center' });
	}

	function showRequest(id: number) {
		dialog.close();
		jump(id);
	}

	let regulars = $state(false);
	let name = $state('');
	let busy = $state(false);
	let message = $state('');
	let error = $state('');
	const holds = $derived(
		new Map(deferred.filter((song) => song.head).map((song) => [song.id, song]))
	);
	const visible = $derived(regulars ? singers.filter((s) => s.regular) : singers);
	const duplicate = $derived(singers.some((s) => singerKey(s.name) === singerKey(name)));

	const save: SubmitFunction = ({ action, formData, cancel }) => {
		if (busy) {
			cancel();
			return;
		}
		busy = true;
		error = '';
		message = '';
		const op = formData.get('op');
		return async ({ result }) => {
			if (result.type === 'success') {
				if (op === 'add') {
					name = '';
					regulars = false;
				} else if (action.searchParams.has('/undoPerformance'))
					message = 'Manual performance undone.';
			} else
				error =
					result.type === 'failure' && typeof result.data?.error === 'string'
						? result.data.error
						: 'Could not confirm that change. Check the rotation before trying again.';
			await refresh();
			busy = false;
		};
	};
	let confirmation: ConfirmAction;
</script>

<ConfirmAction bind:this={confirmation} action="Merge singers" />

<button
	type="button"
	onclick={() => {
		message = '';
		error = '';
		dialog.showModal();
	}}
	class="flex shrink-0 items-center gap-1.5 rounded border border-purple-800 bg-purple-950/50 px-2 py-1.5 text-sm text-purple-200 hover:bg-purple-900"
>
	<Users class="size-4" /> Rotation
</button>
<dialog
	bind:this={dialog}
	aria-labelledby="rotation-title"
	class="m-auto w-[calc(100%-1.5rem)] max-w-lg rounded-xl border border-gray-700 bg-gray-950 text-gray-100 backdrop:bg-black/70"
>
	<div class="flex max-h-[90dvh] flex-col">
		<div class="space-y-3 border-b border-gray-800 p-4">
			<div class="flex items-center justify-between">
				<h2 id="rotation-title" class="text-lg font-semibold">Singer rotation</h2>
				<button
					type="button"
					aria-label="Close rotation"
					class="rounded p-1.5 hover:bg-gray-800"
					onclick={() => dialog.close()}><X class="size-5" /></button
				>
			</div>
			{@render children()}
			<form method="POST" action="?/singer" use:enhance={save} class="flex gap-2">
				<input
					name="name"
					aria-label="Singer name"
					placeholder="Singer or group name"
					bind:value={name}
					autocomplete="off"
					required
					class="min-w-0 flex-1 rounded border-gray-700 bg-gray-900 px-3 py-2 text-sm"
				/>
				<button
					name="op"
					value="add"
					disabled={busy || !name.trim() || duplicate}
					class="rounded bg-purple-700 px-3 text-sm font-medium hover:bg-purple-600 disabled:opacity-50"
					>Add singer</button
				>
			</form>
			{#if duplicate}<p class="text-xs text-amber-200">
					This singer is already in the rotation.
				</p>{/if}
			<div class="flex gap-1 rounded-lg bg-gray-900 p-1 text-sm">
				{#each [false, true] as filter (filter)}
					<button
						type="button"
						aria-pressed={regulars === filter}
						onclick={() => (regulars = filter)}
						class={[
							'flex-1 rounded py-1.5',
							regulars === filter ? 'bg-purple-700' : 'text-gray-300 hover:bg-gray-800',
						]}
					>
						{filter ? 'Regulars' : 'Everyone'} · {filter
							? singers.filter((s) => s.regular).length
							: singers.length}
					</button>
				{/each}
			</div>
			{#if error}<p role="alert" class="text-sm text-red-300">{error}</p>{/if}
			{#if message}<p role="status" class="text-xs text-emerald-300">{message}</p>{/if}
		</div>
		<ol class="min-h-0 divide-y divide-gray-800 overflow-y-auto">
			{#each visible as singer (singerKey(singer.name))}
				{@const hold = singer.nextRequest && holds.get(singer.nextRequest.id)}
				<li
					id={'rotation-' + encodeURIComponent(singerKey(singer.name))}
					tabindex="-1"
					class="flex flex-wrap items-center gap-2 px-3 py-3 focus:bg-purple-950/50 focus:outline-none"
				>
					<form method="POST" action="?/singer" use:enhance={save}>
						<input type="hidden" name="name" value={singer.name} />
						<button
							name="op"
							value={singer.regular ? 'unregular' : 'regular'}
							disabled={busy}
							aria-pressed={singer.regular}
							aria-label={`Regular singer: ${singer.name}`}
							title={singer.regular ? 'Remove from regulars' : 'Mark as regular'}
							class="grid size-9 place-items-center rounded hover:bg-gray-800"
						>
							<Star
								class={[
									'size-5',
									singer.regular ? 'fill-amber-400 text-amber-400' : 'text-gray-500',
								]}
							/>
						</button>
					</form>
					<div class="min-w-0 flex-1">
						<div class="font-medium wrap-anywhere">{singer.name}</div>
						{#if singer.slot !== undefined}
							<p class="text-xs font-medium text-purple-300">#{singer.slot + 1} · {singer.wait}</p>
						{:else if hold}
							<p class="text-xs text-amber-300">
								Deferred · {hold.grace
									? 'Grace until ' +
										new Date(hold.until).toLocaleTimeString([], {
											hour: 'numeric',
											minute: '2-digit',
										})
									: 'Grace ended'}
							</p>
						{/if}
						<p class="text-xs text-gray-400">
							{singer.count}
							{singer.count === 1 ? 'song' : 'songs'} · {singer.lastSang
								? 'Last at ' +
									new Date(singer.lastSang).toLocaleTimeString([], {
										hour: 'numeric',
										minute: '2-digit',
									})
								: singer.count
									? 'Last time unknown'
									: 'Not yet sung'}
						</p>
						{#if singer.queue.length > 1}
							<details class="mt-1 text-xs text-cyan-300">
								<summary class="cursor-pointer truncate py-1 hover:underline"
									>{singer.queue.length} pending · {singer.queue[0].title}</summary
								>
								<ol class="divide-y divide-gray-800">
									{#each singer.queue as song (song.id)}
										<li>
											<button
												type="button"
												onclick={() => showRequest(song.id)}
												class="block w-full py-2 text-left hover:underline"
											>
												<span class="block wrap-anywhere">{song.title}</span>
												<span class="text-gray-400">{song.wait}</span>
											</button>
										</li>
									{/each}
								</ol>
							</details>
						{:else if singer.nextRequest}
							{@const next = singer.nextRequest}
							<button
								type="button"
								title={`Jump to ${next.title}`}
								onclick={() => showRequest(next.id)}
								class="mt-1 flex max-w-full items-center gap-1 rounded py-1 text-left text-xs text-cyan-300 hover:underline"
							>
								<span class="truncate">{next.title}</span><ArrowRight class="size-3 shrink-0" />
							</button>
						{/if}
					</div>
					<button
						type="button"
						disabled={busy}
						aria-label={`Edit ${singer.name}`}
						title="Edit singer"
						class="grid size-9 shrink-0 place-items-center rounded text-gray-400 hover:bg-gray-800 hover:text-white"
						onclick={() => {
							source = renamed = singer.name;
							previous = count = singer.count;
							target = message = error = editError = '';
							editor.showModal();
						}}><Pencil class="size-4" /></button
					>
					<div class="space-y-1 text-center">
						<form method="POST" action="?/singer" use:enhance={save}>
							<input type="hidden" name="name" value={singer.name} />
							<button
								name="op"
								value="sang"
								disabled={busy}
								aria-label={`Record that ${singer.name} sang`}
								class="rounded bg-emerald-800 px-4 py-2 text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
								>Sang</button
							>
						</form>
						{#if singer.slot !== undefined && singer.nextRequest}
							<form method="POST" action="?/rotationAction" use:enhance={save}>
								<input type="hidden" name="id" value={singer.nextRequest.id} />
								<button
									name="kind"
									value="defer"
									disabled={busy}
									aria-label={`Defer ${singer.name}`}
									title="Hold this singer’s songs with a two-minute grace period"
									class="w-full rounded py-1.5 text-sm text-amber-300 hover:bg-amber-950 disabled:opacity-50"
									>Defer</button
								>
							</form>
						{/if}
						{#if singer.lastManualId !== null}
							<form method="POST" action="?/undoPerformance" use:enhance={save}>
								<button
									name="id"
									value={singer.lastManualId}
									disabled={busy}
									aria-label={`Undo ${singer.name}'s last manual song`}
									class="px-2 py-1 text-xs text-gray-400 hover:text-white">Undo</button
								>
							</form>
						{/if}
					</div>
					{#if hold}
						<form
							method="POST"
							action="?/rotationAction"
							use:enhance={save}
							class="flex basis-full justify-end gap-2 text-sm"
						>
							<input type="hidden" name="id" value={hold.id} />
							<button
								name="kind"
								value="front"
								disabled={busy}
								aria-label={`Bring back ${singer.name} first`}
								class="rounded bg-purple-700 px-3 py-2 hover:bg-purple-600 disabled:opacity-50"
								>Bring back first</button
							>
							<button
								name="kind"
								value="next"
								disabled={busy}
								aria-label={`Bring back ${singer.name} next round`}
								class="rounded bg-gray-800 px-3 py-2 hover:bg-gray-700 disabled:opacity-50"
								>Next round</button
							>
						</form>
					{/if}
				</li>
			{:else}
				<li class="p-6 text-center text-sm text-gray-400">
					{regulars
						? 'Star a singer in Everyone to add them here.'
						: 'Add a singer or wait for the first request.'}
				</li>
			{/each}
		</ol>
	</div>
</dialog>

<dialog
	bind:this={editor}
	aria-labelledby="edit-title"
	class="m-auto w-[calc(100%-2rem)] max-w-sm space-y-4 rounded-xl border border-gray-700 bg-gray-950 p-4 text-gray-100 backdrop:bg-black/70"
>
	<div class="flex items-center justify-between gap-2">
		<h2 id="edit-title" class="text-lg font-semibold wrap-anywhere">Edit {source}</h2>
		<button
			type="button"
			aria-label="Close singer editor"
			class="rounded p-2 hover:bg-gray-800"
			onclick={() => editor.close()}><X class="size-5" /></button
		>
	</div>
	<form method="POST" action="?/editSinger" use:enhance={edit} class="flex items-end gap-2 text-sm">
		<input type="hidden" name="name" value={source} />
		<label class="min-w-0 flex-1"
			>Singer name
			<input
				name="destination"
				required
				bind:value={renamed}
				class="mt-1 block w-full rounded border-gray-700 bg-gray-900 text-sm"
			/>
		</label>
		<button
			name="op"
			value="rename"
			disabled={busy || !renamed.trim() || renamed.trim() === source}
			class="rounded bg-purple-700 px-3 py-2.5 hover:bg-purple-600 disabled:opacity-50"
			>Rename</button
		>
	</form>
	<form
		method="POST"
		action="?/editSinger"
		use:enhance={edit}
		class="space-y-2 border-t border-gray-800 pt-4 text-sm"
	>
		<input type="hidden" name="name" value={source} />
		<input type="hidden" name="previous" value={previous} />
		<div class="flex items-end gap-2">
			<label class="min-w-0 flex-1"
				>Song count
				<input
					type="number"
					name="count"
					min="0"
					step="1"
					required
					inputmode="numeric"
					bind:value={count}
					class="mt-1 block w-full rounded border-gray-700 bg-gray-900 text-sm"
				/>
			</label>
			<button
				name="op"
				value="count"
				disabled={busy ||
					count === previous ||
					count === undefined ||
					count < 0 ||
					!Number.isSafeInteger(count)}
				class="rounded bg-purple-700 px-3 py-2.5 hover:bg-purple-600 disabled:opacity-50"
				>Save count</button
			>
		</div>
		<p class="text-xs text-gray-400">
			Lowering the count skips the latest turns in rotation. Completed songs stay in history.
		</p>
	</form>
	{#if others.length}
		<form
			method="POST"
			action="?/editSinger"
			use:enhance={edit}
			class="space-y-2 border-t border-gray-800 pt-4 text-sm"
		>
			<input type="hidden" name="name" value={source} />
			<div class="flex items-end gap-2">
				<label class="min-w-0 flex-1"
					>Merge into
					<select
						name="destination"
						required
						bind:value={target}
						class="mt-1 block w-full rounded border-gray-700 bg-gray-900 text-sm"
					>
						<option value="">Choose a singer</option>
						{#each others as singer (singer.name)}
							<option value={singer.name}>{singer.name}</option>
						{/each}
					</select>
				</label>
				<button
					name="op"
					value="merge"
					disabled={busy || !target}
					class="rounded bg-purple-700 px-3 py-2.5 hover:bg-purple-600 disabled:opacity-50"
					>Merge</button
				>
			</div>
			<p class="text-xs text-gray-400">
				Keeps the selected name and combines both singers’ requests, song counts and regular status.
			</p>
		</form>
	{/if}
	{#if editError}<p role="alert" class="text-sm text-red-300">{editError}</p>{/if}
</dialog>
