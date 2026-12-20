<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import EventStatus from '#lib/comp/event-status.svelte';

	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	let venue = $state('');

	let newEventName = $state('');
	let newEventDate = $state(new Date().toISOString().split('T')[0]);

	const statusOptions = ['upcoming', 'active', 'complete', 'cancelled'];
</script>

<svelte:head>
	<title>Karaoke Admin</title>
</svelte:head>
<div class="min-h-dvh p-4">
	<div class="mx-auto max-w-4xl">
		<header class="mb-6 flex items-center justify-between">
			<h1 class="text-2xl font-bold">Event Management</h1>
			<a
				href={resolve('admin/lists')}
				class="rounded bg-gray-800 px-3 py-2 text-sm hover:bg-gray-700"
			>
				Random Lists
			</a>
		</header>

		{#if form?.error}
			<p role="alert" class="mb-4 rounded bg-red-950 px-4 py-2 text-red-200">{form.error}</p>
		{/if}
		<!-- Create new event -->
		<form method="POST" action="?/create" use:enhance class="mb-8 rounded-lg bg-gray-900 p-4">
			<h2 class="mb-3 font-medium">Create New Event</h2>
			<div class="flex flex-wrap gap-3">
				<input
					type="text"
					name="name"
					bind:value={newEventName}
					placeholder="Event name"
					required
					class="flex-1 rounded bg-gray-800 px-3 py-2 placeholder-gray-500 focus:ring-1 focus:ring-purple-500 focus:outline-none"
				/>
				<input
					type="date"
					name="eventDate"
					bind:value={newEventDate}
					class="rounded bg-gray-800 px-3 py-2 focus:ring-1 focus:ring-purple-500 focus:outline-none"
				/>
				<button
					type="submit"
					class="rounded bg-purple-600 px-4 py-2 font-medium hover:bg-purple-500"
				>
					Create
				</button>
			</div>
			<div class="mt-3 flex flex-wrap items-center gap-3 text-sm">
				<label class="flex items-center gap-2">
					Request link
					<select name="venue" bind:value={venue} class="max-w-56 rounded bg-gray-800 px-3 py-2">
						<option value="">This event only</option>
						{#each data.venues as place (place.code)}
							<option value={place.code}>{place.name} · {place.code}</option>
						{/each}
						<option value="new">New venue…</option>
					</select>
				</label>
				{#if venue === 'new'}
					<input
						name="venueName"
						required
						maxlength="80"
						aria-label="New venue name"
						placeholder="Venue name"
						class="rounded bg-gray-800 px-3 py-2"
					/>
				{/if}
			</div>
			<p class="mt-2 text-sm text-gray-400">
				A venue keeps the same link and QR code across events. Guests can browse and save songs
				between events.
			</p>
			<label class="mt-3 flex items-center gap-2 text-sm text-gray-300">
				<input
					type="checkbox"
					name="pauseRequests"
					class="rounded border-gray-600 bg-gray-800 text-purple-600 focus:ring-purple-500"
				/>
				Start with guest requests paused
			</label>
			<label class="mt-3 flex items-center gap-2 text-sm text-gray-300">
				<input
					type="checkbox"
					name="hideExplicit"
					class="rounded border-gray-600 bg-gray-800 text-purple-600"
				/>
				Hide songs marked explicit
			</label>
		</form>

		<!-- Events list -->
		<div class="space-y-3">
			{#each data.events as event (event.id)}
				<div class="flex flex-wrap items-center gap-4 rounded-lg bg-gray-900 p-4">
					<div class="min-w-0 grow basis-72">
						<div class="flex items-center gap-2">
							<span class="font-medium">{event.name}</span>
							<EventStatus {event} />
							{#if event.pendingCount + event.doneCount > 0}
								<div class="flex gap-px rounded-full text-xs">
									<div class="rounded-l-full bg-emerald-600 px-2 py-1">
										{event.pendingCount}
									</div>
									<div class="rounded-r-full bg-gray-500 px-2 py-1">
										{event.doneCount}
									</div>
								</div>
							{/if}
						</div>
						<div class="mt-1 text-sm text-gray-500">
							{event.eventDate} · <code class="text-gray-400">{event.code}</code>
							{#if !event.requestsOpen}<span class="text-amber-300"> · Requests paused</span>{/if}
						</div>
						{#if event.venueCode}
							<a
								class="mt-2 block text-sm break-words text-purple-300 underline"
								href={resolve('/event/[eventCode]', { eventCode: event.venueCode })}
							>
								{data.venues.find((place) => place.code === event.venueCode)?.name} · /event/{event.venueCode}
							</a>
						{:else}
							<details class="mt-2 text-sm">
								<summary class="cursor-pointer text-purple-300">
									Reuse this link for a venue
								</summary>
								<form
									method="POST"
									action="?/makeVenue"
									use:enhance
									class="mt-2 flex flex-wrap gap-2"
								>
									<input type="hidden" name="code" value={event.code} />
									<input
										name="venueName"
										required
										maxlength="80"
										aria-label="Venue name for {event.name}"
										placeholder="Venue name"
										class="min-w-0 rounded bg-gray-800 px-3 py-2"
									/>
									<button class="rounded bg-purple-700 px-3 py-1 hover:bg-purple-600">
										Save venue
									</button>
								</form>
							</details>
						{/if}
					</div>

					<form method="POST" action="?/updateStatus" use:enhance class="flex items-center gap-2">
						<input type="hidden" name="code" value={event.code} />
						<select
							name="status"
							class="rounded bg-gray-800 px-2 py-1 text-sm focus:ring-1 focus:ring-purple-500 focus:outline-none"
						>
							{#each statusOptions as status (status)}
								<option value={status} selected={event.status === status}>{status}</option>
							{/each}
						</select>
						<button type="submit" class="rounded bg-gray-700 px-3 py-1 text-sm hover:bg-gray-600">
							Update
						</button>
					</form>

					<a
						href={resolve(`event/${event.venueCode ?? event.code}?kiosk=1`)}
						target="_blank"
						rel="noopener noreferrer"
						class="rounded bg-purple-950 px-3 py-1 text-sm text-purple-200 hover:bg-purple-900"
					>
						Kiosk ↗
					</a>
					<a
						href={resolve(`admin/${event.code}`)}
						class="rounded bg-gray-700 px-3 py-1 text-sm hover:bg-gray-600"
					>
						Queue →
					</a>
				</div>
			{/each}

			{#if data.events.length === 0}
				<p class="text-center text-gray-500">No events yet. Create one above.</p>
			{/if}
		</div>
	</div>
</div>
