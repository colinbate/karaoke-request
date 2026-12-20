<script lang="ts">
	import { onDestroy } from 'svelte';

	let dialog: HTMLDialogElement;
	let input: HTMLInputElement;
	let song = $state('');
	let respond: ((name: string) => void) | undefined;

	export function ask(title: string, artist: string) {
		song = `${title} — ${artist}`;
		input.value = '';
		dialog.showModal();
		input.focus();
		return new Promise<string>((resolve) => {
			respond = resolve;
		});
	}

	export function dismiss(name = '') {
		if (!respond) return;
		input.value = '';
		dialog.close();
		respond(name);
		respond = undefined;
	}

	onDestroy(() => respond?.(''));
</script>

<svelte:window onpagehide={() => dismiss()} />
<dialog
	bind:this={dialog}
	aria-labelledby="kiosk-title"
	aria-describedby="kiosk-song"
	oncancel={() => dismiss()}
	class="m-auto w-[min(26rem,92vw)] rounded-2xl border border-purple-700 bg-gray-900 p-6 text-white backdrop:bg-black/75"
>
	<h2 id="kiosk-title" class="text-xl font-semibold">Who’s singing?</h2>
	<p id="kiosk-song" class="mt-2 text-purple-200">{song}</p>
	<form
		method="dialog"
		autocomplete="off"
		onsubmit={(event) => {
			event.preventDefault();
			if (input.value.trim()) dismiss(input.value.trim());
		}}
	>
		<label class="mt-5 block font-medium">
			Name or group
			<input
				bind:this={input}
				required
				pattern=".*\S.*"
				autocomplete="off"
				data-1p-ignore
				class="mt-2 w-full rounded-lg bg-gray-800 px-3 py-3 text-lg focus:ring-2 focus:ring-purple-400"
			/>
		</label>
		<p class="mt-2 text-sm text-gray-300">
			Use the same name each time so the host can keep your songs together.
		</p>
		<div class="mt-6 flex justify-end gap-3">
			<button type="button" onclick={() => dismiss()} class="rounded-lg bg-gray-700 px-4 py-3">
				Cancel
			</button>
			<button
				type="submit"
				class="rounded-lg bg-purple-600 px-4 py-3 font-semibold hover:bg-purple-500"
			>
				Send request
			</button>
		</div>
	</form>
</dialog>
