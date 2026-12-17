<script lang="ts">
	import { ContextMenu as ContextMenuPrimitive } from "bits-ui";
	import { coordinateMenu } from "../menu-coordination";

	let { open = $bindable(false), onOpenChange, ...restProps }: ContextMenuPrimitive.RootProps = $props();

	const change = coordinateMenu(() => {
		open = false;
		onOpenChange?.(false);
	}, (next) => onOpenChange?.(next));
</script>

<ContextMenuPrimitive.Root bind:open onOpenChange={change} {...restProps} />
