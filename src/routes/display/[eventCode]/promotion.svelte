<script lang="ts">
	import { fade } from 'svelte/transition';
	import type { DisplayUpNext } from '#lib/display.ts';
	let {
		eventName,
		qrCode,
		requestLabel,
		upNext,
	}: { eventName: string; qrCode: string; requestLabel: string; upNext: DisplayUpNext | null } =
		$props();
</script>

<section
	transition:fade|global
	aria-label="Event promotion"
	class="absolute inset-0 flex flex-col items-center gap-[2vh] px-[5vw] py-[4vh] text-center"
>
	<h1
		class="line-clamp-2 max-w-full text-[min(6.4vh,5.5vw)] leading-[1.1] font-bold tracking-tight text-balance wrap-anywhere"
	>
		{eventName}
	</h1>
	<div
		class={[
			'grid min-h-0 w-full flex-1 place-items-center',
			upNext &&
				'grid-rows-[minmax(0,1.2fr)_minmax(0,1fr)] gap-[4vmin] landscape:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] landscape:grid-rows-1',
		]}
	>
		<div class="flex h-full min-h-0 w-full flex-col items-center justify-center gap-[2vmin]">
			<div class="[container-type:size] grid min-h-0 w-full flex-1 place-items-center">
				{#if qrCode}
					<img
						in:fade
						src={qrCode}
						alt="Scan to open the event song list"
						class="size-[min(100cqmin,68vmin)] rounded-[2vmin] bg-white shadow-2xl [image-rendering:pixelated]"
					/>
				{/if}
			</div>
			<p class="text-[3.6vmin] leading-tight font-medium">Scan to choose a song</p>
		</div>
		{#if upNext}
			<div class="flex max-h-full min-w-0 flex-col items-center gap-[2vmin] overflow-hidden">
				<div
					class="rounded-full border border-cyan-200/30 bg-cyan-300/10 px-[3vmin] py-[1vmin] text-[3.2vmin] leading-tight font-semibold text-cyan-100"
				>
					Up next
				</div>
				<div
					class="line-clamp-2 max-w-full text-[min(11vmin,8vw)] leading-[1.08] font-bold tracking-tight text-balance wrap-anywhere"
				>
					{upNext.singer}
				</div>
				{#if upNext.title}<div
						class="line-clamp-2 max-w-full text-[4.5vmin] leading-tight font-semibold text-balance wrap-anywhere"
					>
						{upNext.title}
					</div>{/if}
				{#if upNext.artist}<div
						class="max-w-full truncate text-[3.4vmin] leading-tight text-white/70"
					>
						{upNext.artist}
					</div>{/if}
				{#if upNext.randomLabel}<div class="max-w-full truncate text-[2.4vmin] text-cyan-200">
						{upNext.randomLabel}
					</div>{/if}
			</div>
		{/if}
	</div>
	<p class="max-w-full truncate text-[min(2.8vh,3.5vw)] leading-tight font-medium text-white/70">
		{requestLabel}
	</p>
</section>
