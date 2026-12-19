<script lang="ts">
	import { enhance } from '$app/forms';
	import { tick, onDestroy, type Snippet } from 'svelte';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { GripVertical } from '@lucide/svelte';
	import type { PageData } from './$types';

	type Row = PageData['pending'][number];
	let {
		pending,
		children,
		refresh,
	}: { pending: Row[]; children: Snippet<[Row]>; refresh: () => Promise<void> } = $props();
	let list: HTMLDivElement;
	let dialog: HTMLDialogElement;
	let form: HTMLFormElement;
	let moving = $state(false);
	let error = $state('');
	let selected = $state<number>();
	let target = $state<number>();
	let drag = $state<{
		id: number;
		pointer: number;
		y: number;
		start: number;
		active: boolean;
	} | null>(null);
	let timer: ReturnType<typeof setInterval> | undefined;
	let order = $state.raw<number[]>([]);
	let suppressClick = false;
	const heads = $derived(pending.filter((song) => song.head));
	const current = $derived(pending.find((r) => r.id === selected));

	function begin(event: PointerEvent & { currentTarget: HTMLButtonElement }, id: number) {
		if (event.button !== 0 || !event.isPrimary || moving) return;
		suppressClick = false;
		order = heads.map((r) => r.id);
		drag = { id, pointer: event.pointerId, start: event.clientY, y: event.clientY, active: false };
		event.currentTarget.setPointerCapture(event.pointerId);
	}

	function move(event: PointerEvent) {
		if (!drag || drag.pointer !== event.pointerId) return;
		drag.y = event.clientY;
		if (!drag.active && Math.abs(drag.y - drag.start) > 5) {
			drag.active = true;
			suppressClick = true;
			timer = setInterval(updateTarget, 30);
		}
		if (drag.active) updateTarget();
	}

	function updateTarget() {
		if (!drag) return;
		if (!heads.some((row) => row.id === drag?.id)) {
			cancelDrag();
			return;
		}
		const scroll = list.parentElement!;
		const bounds = scroll.getBoundingClientRect();
		if (drag.y < bounds.top + 36) scroll.scrollTop -= 12;
		else if (drag.y > bounds.bottom - 36) scroll.scrollTop += 12;
		let best = Infinity;
		for (const row of list.children) {
			if (!row.hasAttribute('data-head')) continue;
			const box = row.getBoundingClientRect();
			const distance = Math.abs(drag.y - (box.top + box.bottom) / 2);
			if (distance < best) {
				best = distance;
				target = Number(row.getAttribute('data-id'));
			}
		}
	}

	function cancelDrag() {
		clearInterval(timer);
		drag = null;
		target = undefined;
	}
	onDestroy(cancelDrag);

	function drop(event: PointerEvent) {
		if (!drag || drag.pointer !== event.pointerId) return;
		const { id, active } = drag;
		const destination = target;
		cancelDrag();
		if (active && destination && destination !== id) submit(id, destination);
	}

	function choose(event: MouseEvent, id: number) {
		if (event.detail && suppressClick) {
			suppressClick = false;
			return;
		}
		order = heads.map((r) => r.id);
		selected = id;
		target = id;
		dialog.showModal();
	}

	function submit(id: number, destination: number) {
		selected = id;
		target = destination;
		form.requestSubmit();
	}

	const save: SubmitFunction = ({ formData, cancel }) => {
		if (!selected || !target || moving || selected === target) {
			cancel();
			return;
		}
		const id = selected;
		formData.set('kind', 'move');
		formData.set('id', String(id));
		formData.set('target', String(target));
		formData.set('order', order.join(','));
		moving = true;
		error = '';
		dialog.close();
		return async ({ result }) => {
			if (result.type !== 'success')
				error =
					result.type === 'failure' && typeof result.data?.error === 'string'
						? result.data.error
						: 'Could not confirm the new order. Check the queue.';
			await refresh();
			moving = false;
			selected = undefined;
			target = undefined;
			await tick();
			document.getElementById(`request-${id}`)?.scrollIntoView({ block: 'nearest' });
		};
	};
</script>

<dialog
	bind:this={dialog}
	aria-label="Move singer"
	class="m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl border border-gray-700 bg-gray-900 p-4 text-gray-100 backdrop:bg-black/60"
>
	<form
		bind:this={form}
		method="POST"
		action="?/rotationAction"
		use:enhance={save}
		class="space-y-4"
	>
		<h2 class="font-semibold">
			Move {current?.name || 'Unassigned'}{current?.title ? ' · ' + current.title : ''}
		</h2>
		<label class="block text-sm"
			>Singer position
			<select class="mt-2 block w-full rounded border-gray-700 bg-gray-800" bind:value={target}>
				{#each heads as request, i (request.id)}
					<option value={request.id}
						>{i + 1} · {request.name || 'Unassigned'} — {request.title || 'Song not listed'}</option
					>
				{/each}
			</select>
		</label>
		<div class="flex justify-end gap-2">
			<button
				type="button"
				class="rounded px-3 py-2 hover:bg-gray-800"
				onclick={() => dialog.close()}>Cancel</button
			>
			<button
				disabled={!current || target === selected || !target}
				class="rounded bg-purple-700 px-4 py-2 disabled:opacity-50">Move</button
			>
		</div>
	</form>
</dialog>
{#if error}<p role="alert" class="mb-2 text-sm text-red-300">{error}</p>{/if}
<div bind:this={list} aria-busy={moving} class="space-y-2">
	{#each pending as req, i (req.id)}
		{@const destination = drag?.active && target === req.id && drag.id !== req.id}
		{#if pending[i - 1]?.round !== req.round}
			<h3
				class="sticky top-0 z-10 flex items-center gap-3 bg-gray-950 py-2 text-sm font-semibold text-purple-300"
			>
				Round {req.round}
				<span class="h-px flex-1 bg-purple-900"></span>
			</h3>
		{/if}
		<article
			tabindex="-1"
			id={`request-${req.id}`}
			data-id={req.id}
			data-head={req.head ? '' : undefined}
			class={[
				'relative flex gap-2 rounded-lg border bg-gray-900 py-2 pr-3 pl-1 focus:ring-2 focus:ring-cyan-400 focus:outline-none',
				(drag?.active && drag.id === req.id) || (moving && selected === req.id)
					? 'border-purple-400 bg-purple-950'
					: 'border-gray-800',
			]}
		>
			{#if destination && drag}
				<div
					class={[
						'pointer-events-none absolute inset-x-0 z-10 h-1 rounded-full bg-purple-400',
						i < order.indexOf(drag.id) ? '-top-2' : '-bottom-2',
					]}
				></div>
			{/if}
			<button
				type="button"
				disabled={moving || heads.length === 1 || !req.head}
				aria-label={`Move ${req.name || req.title} from position ${i + 1}`}
				title={req.head ? 'Drag or click to move singer' : 'Follows this singer’s earlier songs'}
				class="flex w-8 shrink-0 touch-none flex-col items-center justify-center rounded text-xs text-gray-400 select-none hover:bg-gray-800 active:cursor-grabbing enabled:cursor-grab disabled:opacity-50"
				onpointerdown={(e) => begin(e, req.id)}
				onpointermove={move}
				onpointerup={drop}
				onpointercancel={cancelDrag}
				onlostpointercapture={() => {
					if (drag) cancelDrag();
				}}
				onclick={(e) => choose(e, req.id)}
			>
				{#if req.head}<GripVertical class="size-5" />{/if}{i + 1}
			</button>
			{@render children(req)}
		</article>
	{/each}
</div>
