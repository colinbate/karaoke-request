<script lang="ts">
	import type { KaraokeEvent } from '#lib/server/db/schema.ts';
	import { EVENT_STATUS_COLORS } from '#lib/statuses.ts';

	let { event }: { event: Pick<KaraokeEvent, 'status'> } = $props();
</script>

<span class="rounded px-2 py-0.5 text-xs {EVENT_STATUS_COLORS[event.status]}">
	{event.status}
</span>
