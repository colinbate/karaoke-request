<script lang="ts">
	import { fade } from 'svelte/transition';
	import { onMount } from 'svelte';
	import { intermissionImage } from '#lib/intermission.ts';

	let { eventCode }: { eventCode: string } = $props();
	let src = $state<string>();
	let loading = $state(true);
	onMount(() => {
		let disposed = false;
		let url: string | undefined;
		async function loadSlide() {
			const image = await intermissionImage(eventCode).catch(() => undefined);
			if (disposed) return;
			if (image) url = URL.createObjectURL(image);
			// Start fading only when the browser has pixels ready to paint.
			const preview = new Image();
			preview.src = url ?? '/lost-in-karaoke.webp';
			try {
				await preview.decode();
				if (!disposed) src = url;
			} catch {
				// Keep the built-in slide if the custom image cannot be decoded.
			} finally {
				if (!disposed) loading = false;
			}
		}
		void loadSlide();
		return () => {
			disposed = true;
			if (url) URL.revokeObjectURL(url);
		};
	});
</script>

<div class="[container-type:size] grid h-full w-full grid-cols-1 grid-rows-1 place-items-center">
	{#if src}
		<img
			transition:fade|global
			{src}
			alt="Intermission"
			class="h-full w-full object-contain"
			onerror={() => (src = undefined)}
		/>
	{:else if !loading}
		<div transition:fade|global class="flex flex-col items-center">
			<img
				src="/lost-in-karaoke.webp"
				alt="Lost in Karaoke"
				class="size-[65cqmin] object-contain"
			/>
			<h1 class="text-[9cqmin] leading-tight font-semibold tracking-tight">Intermission</h1>
		</div>
	{/if}
</div>
