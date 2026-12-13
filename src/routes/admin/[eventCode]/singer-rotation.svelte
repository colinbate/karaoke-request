<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { Star, X, ArrowRight, Users } from '@lucide/svelte';
	import { singerKey } from '$lib/rotation';
	import type { PageData } from './$types';

	let {
		singers,
		refresh,
		jump,
	}: {
		singers: PageData['singers'];
		refresh: () => Promise<void>;
		jump: (id: number) => void;
	} = $props();

	let dialog: HTMLDialogElement;
	let regulars = $state(false);
	let name = $state('');
	let busy = $state(false);
	let message = $state('');
	let error = $state('');
	const visible = $derived(regulars ? singers.filter((s) => s.regular) : singers);
	const duplicate = $derived(singers.some((s) => singerKey(s.name) === singerKey(name)));

	const save: SubmitFunction = ({ formData, cancel }) => {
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
				} else if (!op) message = 'Manual performance undone.';
			} else error = 'Could not confirm that change. Check the rotation before trying again.';
			await refresh();
			busy = false;
		};
	};
</script>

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
			<form method="POST" action="?/singer" use:enhance={save} class="flex gap-2">
				<input
					name="name"
					aria-label="Singer name"
					placeholder="Singer name"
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
				<li class="flex items-center gap-2 px-3 py-3">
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
						<p class="text-xs text-gray-400">
							{singer.count}
							{singer.count === 1 ? 'song' : 'songs'} · {singer.lastSang
								? 'Last at ' +
									new Date(singer.lastSang).toLocaleTimeString([], {
										hour: 'numeric',
										minute: '2-digit',
									})
								: 'Not yet sung'}
						</p>
						{#if singer.nextRequest}
							{@const next = singer.nextRequest}
							<button
								type="button"
								title={`Jump to ${next.title}`}
								onclick={() => {
									dialog.close();
									jump(next.id);
								}}
								class="mt-1 flex max-w-full items-center gap-1 rounded py-1 text-left text-xs text-cyan-300 hover:underline"
							>
								<span class="shrink-0">{singer.pendingCount} pending ·</span><span class="truncate"
									>{next.title}</span
								><ArrowRight class="size-3 shrink-0" />
							</button>
						{/if}
					</div>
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
