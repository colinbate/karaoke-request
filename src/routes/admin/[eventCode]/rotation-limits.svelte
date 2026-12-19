<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import type { PageData } from './$types';

	let {
		event,
		closed,
		refresh,
	}: { event: PageData['eventinfo']; closed: boolean; refresh: () => Promise<void> } = $props();
	let dialog: HTMLDialogElement;
	let limit = $state<number | undefined>();
	let cutoff = $state('');
	let error = $state('');
	let saving = $state(false);

	function open() {
		limit = event.rotationLimit ?? undefined;
		cutoff = '';
		if (event.newcomerCutoff) {
			const date = new Date(event.newcomerCutoff);
			cutoff = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
				.toISOString()
				.slice(0, 16);
		}
		error = '';
		dialog.showModal();
	}
	const save: SubmitFunction = ({ formData }) => {
		formData.set('cutoff', cutoff ? new Date(cutoff).toISOString() : '');
		saving = true;
		return async ({ result }) => {
			if (result.type === 'success') {
				dialog.close();
				await refresh();
			} else error = 'Could not save rotation limits. Check your settings.';
			saving = false;
		};
	};
</script>

<div class="mt-1 flex items-center justify-between text-xs">
	<span class={closed ? 'text-amber-300' : 'text-gray-400'}
		>{closed || !event.requestsOpen
			? 'New singers paused'
			: 'Accepting new singers'}{event.rotationLimit
			? ` · ${event.rotationLimit} min limit`
			: ''}</span
	>
	<button type="button" onclick={open} class="rounded px-2 py-1.5 text-purple-300 hover:bg-gray-800"
		>Rotation limits</button
	>
</div>
<dialog
	bind:this={dialog}
	aria-labelledby="limits-title"
	class="m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl border border-gray-700 bg-gray-950 p-5 text-gray-100 backdrop:bg-black/70"
>
	<form method="POST" action="?/rotationSettings" use:enhance={save} class="space-y-4 text-sm">
		<h2 id="limits-title" class="text-lg font-semibold">Rotation limits</h2>
		<p class="text-gray-300">
			Pause new singers when either limit is reached. Existing singers and host requests can
			continue. Leave a field blank to disable that limit.
		</p>
		<label class="block"
			>Maximum round length (minutes)
			<input
				name="limit"
				type="number"
				min="1"
				step="1"
				bind:value={limit}
				class="mt-1 block w-full rounded border-gray-700 bg-gray-900"
			/>
		</label>
		<p class="text-xs text-gray-400">
			Allow 4½ minutes per singer or group, including reserved places for deferred singers.
		</p>
		<label class="block"
			>Stop new singers at (local time)
			<input
				type="datetime-local"
				bind:value={cutoff}
				class="mt-1 block w-full min-w-0 rounded border-gray-700 bg-gray-900"
			/>
		</label>
		{#if error}<p role="alert" class="text-red-300">{error}</p>{/if}
		<div class="flex justify-end gap-2">
			<button
				type="button"
				onclick={() => dialog.close()}
				class="rounded px-4 py-2 hover:bg-gray-800">Cancel</button
			>
			<button
				disabled={saving}
				class="rounded bg-purple-700 px-4 py-2 hover:bg-purple-600 disabled:opacity-50"
				>Save limits</button
			>
		</div>
	</form>
</dialog>
