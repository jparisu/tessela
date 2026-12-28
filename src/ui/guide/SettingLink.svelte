<script lang="ts">
  import { FIELDS } from '../../engine/schema'
  import type { DETAILS } from './details'
  let { to }: { to: keyof typeof DETAILS } = $props()
</script>

<a href={`#guide/settings/${to}`}>{FIELDS.find((f) => f.key === to)!.label}</a>
