<script lang="ts">
	import { X } from '@lucide/svelte';
	import type { Snippet } from 'svelte';

	let {
		title,
		header,
		children,
	}: {
		title: string;
		header?: Snippet;
		children: Snippet;
	} = $props();

	const heading = $props.id();
	let dialog: HTMLDialogElement;

	export function showModal() {
		dialog.showModal();
	}

	export function close() {
		dialog.close();
	}
</script>

<dialog
	bind:this={dialog}
	aria-labelledby={heading}
	class="m-auto w-[calc(100%-1.5rem)] max-w-lg rounded-xl border border-gray-700 bg-gray-950 text-gray-100 backdrop:bg-black/70"
>
	<div class="flex max-h-[90dvh] flex-col">
		<div class="space-y-3 border-b border-gray-800 p-4">
			<div class="flex items-center justify-between gap-2">
				<h2 id={heading} class="text-lg font-semibold">{title}</h2>
				<button
					type="button"
					aria-label={`Close ${title}`}
					class="rounded p-1.5 hover:bg-gray-800"
					onclick={close}
				>
					<X class="size-5" />
				</button>
			</div>
			{@render header?.()}
		</div>
		<div class="min-h-0 overflow-y-auto">
			{@render children()}
		</div>
	</div>
</dialog>
