<script lang="ts">
	import { tick } from 'svelte';
	let { action, destructive = false }: { action: string; destructive?: boolean } = $props();
	let dialog: HTMLDialogElement;
	let question = $state('');
	let detail = $state('');

	export async function ask(title: string, description: string) {
		question = title;
		detail = description;
		await tick();
		dialog.returnValue = '';
		dialog.showModal();
		return new Promise<boolean>((resolve) => {
			dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), {
				once: true,
			});
		});
	}
</script>

<dialog
	bind:this={dialog}
	aria-label={question}
	class="m-auto w-[calc(100%-2rem)] max-w-sm space-y-3 rounded-xl border border-gray-700 bg-gray-950 p-5 text-gray-100 backdrop:bg-black/70"
>
	<h2 class="text-lg font-semibold wrap-anywhere">{question}</h2>
	<p class="text-sm wrap-anywhere text-gray-300">{detail}</p>
	<form method="dialog" class="flex justify-end gap-2 pt-2 text-sm font-medium">
		<button value="cancel" class="rounded px-4 py-2 text-gray-200 hover:bg-gray-800">Cancel</button>
		<button
			value="confirm"
			class={[
				'rounded px-4 py-2 text-white',
				destructive ? 'bg-red-700 hover:bg-red-600' : 'bg-purple-700 hover:bg-purple-600',
			]}
		>
			{action}
		</button>
	</form>
</dialog>
