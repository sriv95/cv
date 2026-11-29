<script lang="ts">
  import type { CvData } from './schema';

  /**
   * Seam for the YAML editor (stage B2). `data` is the dataset in use. Call `onData(next)` with a
   * new valid CvData to replace it at runtime; App reconciles selection and order.
   */
  let { data, onData }: { data: CvData; onData: (next: CvData) => void } = $props();
  void data;
  void onData;
</script>

<div class="rounded-xl border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
  Data editor coming soon.
</div>
