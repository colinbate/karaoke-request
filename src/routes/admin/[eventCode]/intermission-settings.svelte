<script lang="ts">
	import { ImagePlus, X } from '@lucide/svelte';
	import { intermissionImage } from '#lib/intermission.ts';
	import IntermissionSlide from '#lib/comp/intermission-slide.svelte';
	import { defaultDisplayColors, displayBackground, type DisplayColors } from '#lib/display.ts';
	let {
		eventCode,
		colors,
		onChange,
	}: { eventCode: string; colors: DisplayColors | null; onChange: () => void } = $props();
	let dialog: HTMLDialogElement;
	let visible = $state(false);
	let error = $state('');
	let saving = $state(false);
	let revision = $state(0);

	async function save(file: File | null) {
		saving = true;
		error = '';
		try {
			if (file) {
				const bitmap = await createImageBitmap(file);
				bitmap.close();
			}
			await intermissionImage(eventCode, file);
			revision++;
			onChange();
		} catch {
			error = 'Could not save this change. Check the image and available browser storage.';
		} finally {
			saving = false;
		}
	}
</script>

<button
	type="button"
	title="Intermission image"
	aria-label="Intermission image"
	class="grid size-9 place-items-center rounded bg-gray-800 hover:bg-gray-700"
	onclick={() => {
		visible = true;
		error = '';
		dialog.showModal();
	}}
>
	<ImagePlus class="size-5" />
</button>
<dialog
	bind:this={dialog}
	onclose={() => (visible = false)}
	aria-labelledby="intermission-heading"
	class="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-gray-700 bg-gray-900 p-5 text-gray-100 backdrop:bg-black/60"
>
	<div class="flex items-center justify-between">
		<h2 id="intermission-heading" class="text-lg font-semibold">Intermission image</h2>
		<button
			type="button"
			aria-label="Close"
			class="rounded p-2 hover:bg-gray-800"
			onclick={() => dialog.close()}
		>
			<X class="size-5" />
		</button>
	</div>
	<div
		class="my-4 aspect-video overflow-hidden rounded-lg"
		style:background={displayBackground(colors ?? defaultDisplayColors)}
	>
		{#if visible}
			{#key revision}<IntermissionSlide {eventCode} />{/key}
		{/if}
	</div>
	<p class="mb-4 text-sm text-gray-300">
		Choose an image for this event on this browser. Changes appear immediately during intermission.
		A widescreen image fills a 16:9 TV.
	</p>
	<input
		type="file"
		accept="image/png,image/jpeg,image/webp"
		aria-label="Choose intermission image"
		disabled={saving}
		class="w-full text-sm file:mr-3 file:cursor-pointer file:rounded file:bg-purple-700 file:px-3 file:py-2 file:text-white"
		onchange={(event) => {
			const file = event.currentTarget.files?.[0];
			if (file) void save(file);
			event.currentTarget.value = '';
		}}
	/>
	{#if error}<p role="alert" class="mt-3 text-sm text-red-300">{error}</p>{/if}
	<button
		type="button"
		disabled={saving}
		class="mt-4 rounded bg-gray-800 px-3 py-2 text-sm hover:bg-gray-700"
		onclick={() => save(null)}
	>
		Restore default slide
	</button>
</dialog>
