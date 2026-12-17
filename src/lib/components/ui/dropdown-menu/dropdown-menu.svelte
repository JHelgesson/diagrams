<script lang="ts">
	import { DropdownMenu as DropdownMenuPrimitive } from "bits-ui";
	import { coordinateMenu } from "../menu-coordination";

	let { open = $bindable(false), onOpenChange, ...restProps }: DropdownMenuPrimitive.RootProps = $props();
	const change = coordinateMenu(() => {
		open = false;
		onOpenChange?.(false);
	}, (next) => onOpenChange?.(next));
</script>

<DropdownMenuPrimitive.Root bind:open onOpenChange={change} {...restProps} />
