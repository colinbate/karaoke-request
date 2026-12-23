<script lang="ts">
	import { resolve } from '$app/paths';
	import { ArrowRight, ListMusic } from '@lucide/svelte';

	let { data } = $props();
	let hasEvents = $derived(data.events.length > 0);
</script>

<svelte:head>
	<title>Colin’s Karaoke</title>
</svelte:head>

<main
	class="flex min-h-dvh items-center justify-center bg-radial-[ellipse_at_50%_40%] from-purple-900/40 via-violet-950/20 to-transparent to-70% px-5 py-10"
>
	<div class="w-full max-w-sm text-center">
		<svg
			aria-hidden="true"
			viewBox="0 0 360 124"
			class="mx-auto w-full max-w-xs drop-shadow-[0_0_10px_#b04aff80]"
		>
			<defs>
				<linearGradient id="wave" gradientUnits="userSpaceOnUse" x1="0" x2="120">
					<stop stop-color="#a855f7" stop-opacity="0" />
					<stop offset="1" stop-color="#e879f9" />
				</linearGradient>
				<path
					id="bars"
					stroke="url(#wave)"
					stroke-width="4"
					stroke-linecap="round"
					d="M4 62v2m8-5v8m8-14v20m8-15v10m8-7v4m8-14v24m8-29v34m8-24v14m8-11v8m8-22v36m8-48v60m8-49v38m8-28v18m8-23v28m8-19v10"
				/>
			</defs>
			<use href="#bars" />
			<use href="#bars" transform="translate(360 0) scale(-1 1)" />
			<g fill="none" stroke-linecap="round" stroke-linejoin="round">
				<path stroke="#f0abfc" stroke-width="4" d="M151 90c-15 17 0 30 24 17s35-6 39 1" />
				<g transform="rotate(40 180 60)" stroke-width="5">
					<path stroke="#c4b5fd" d="M166 48l7 53q7 4 14 0l7-53M179 68v7" />
					<circle cx="180" cy="30" r="25" stroke="#f9a8d4" fill="#31164b" />
					<path d="M154 30h52" stroke="#f9a8d4" />
				</g>
			</g>
			<path
				fill="#f5d0fe"
				d="M145 14q1 12 10 13-9 1-10 13-1-12-10-13 9-1 10-13M220 66q1 9 8 10-7 1-8 10-1-9-8-10 7-1 8-10"
			/>
		</svg>

		<h1
			class="mt-4 text-[clamp(3rem,15vw,4.5rem)] leading-none font-black tracking-tighter text-white italic"
		>
			<span class="mb-1 block -rotate-6 text-[0.47em] font-bold tracking-tight text-pink-300">
				Colin’s
			</span>
			Karaoke
		</h1>

		{#if hasEvents}
			<h2 class="mt-9 mb-4 font-medium text-purple-100">Join an active event</h2>
			<div class="space-y-3">
				{#each data.events as event (event.id)}
					<a
						href={resolve(`event/${event.code}`)}
						class="group flex items-center justify-between gap-4 rounded-2xl bg-purple-600 px-6 py-5 text-left text-xl font-bold text-white shadow-lg shadow-purple-900/40 transition-colors hover:bg-purple-700 focus-visible:outline-2 focus-visible:outline-offset-4"
					>
						<span class="wrap-anywhere">{event.name}</span>
						<ArrowRight
							aria-hidden="true"
							class="shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-1"
						/>
					</a>
				{/each}
			</div>
		{:else}
			<p class="mt-9 text-lg font-semibold">No active events right now.</p>
			<p class="mt-1 text-gray-400">Pick a song for next time.</p>
		{/if}

		<a
			href={resolve('event/browse')}
			class={[
				'mt-5 inline-flex items-center justify-center gap-2.5 rounded-xl px-5 py-3 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-4',
				hasEvents
					? 'text-purple-300 hover:text-white'
					: 'border border-purple-400/40 bg-purple-400/10 text-purple-100 hover:bg-purple-400/20',
			]}
		>
			<ListMusic size={20} aria-hidden="true" />
			Browse the song list
		</a>
	</div>
</main>
