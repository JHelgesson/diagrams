<script lang="ts">
  import { productName } from "$lib/product";
  import SettingsScreen from "@/features/settings/settings-screen.svelte";
</script>

<svelte:head>
  <title>Settings | {productName}</title>
  <meta name="description" content="Configure local AI diagram generation." />
</svelte:head>

<SettingsScreen />
