<script lang="ts">
  import { asset } from "$app/paths";

  let { class: className = "" }: { class?: string } = $props();
</script>

<img src={asset("/thunkloom-mark.svg")} alt="" class={["shrink-0", className]} />
