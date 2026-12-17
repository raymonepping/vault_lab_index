<script setup lang="ts">
// The running or last operation: what make printed (redacted by the
// controller, D12), how long it took, and how it ended.
import { CircleCheck, CircleX, LoaderCircle, RotateCcw } from '@lucide/vue'
import { ago, seconds, type Operation } from '~/composables/labs'

const props = defineProps<{ operation: Operation; now: number }>()
const emit = defineEmits<{ retry: [Operation]; dismiss: [] }>()
const log = ref<HTMLElement | null>(null)
const follow = ref(true)
const open = ref(false)

const running = computed(() => props.operation.state === 'running')
// Every run starts folded to one line (title and time); the full output is a
// click away, and stays open while it runs. A run that ended a while ago also
// says when.
const endedAt = computed(() => props.operation.startedAt + (props.operation.durationMs ?? 0))
const old = computed(() => !running.value && props.now - endedAt.value > 5 * 60_000)
watch(() => props.operation.id, () => { open.value = false })
const elapsed = computed(() => (running.value ? props.now - props.operation.startedAt : props.operation.durationMs))
const title = computed(() => {
  const o = props.operation
  const verb = o.action === 'up' ? 'Start' : 'Stop'
  const when = old.value ? `, ${ago(endedAt.value, props.now)}` : ''
  if (o.state === 'running') return `${verb} of ${o.lab} is running`
  if (o.state === 'succeeded') return `${verb} of ${o.lab} finished${when}`
  if (o.state === 'timed-out') return `${verb} of ${o.lab} timed out${when}`
  return `${verb} of ${o.lab} failed (exit code ${o.exitCode ?? 'none'})${when}`
})

function onScroll() {
  const el = log.value
  if (el) follow.value = el.scrollHeight - el.scrollTop - el.clientHeight < 24
}
watch([() => props.operation.lines?.length, open], async () => {
  await nextTick()
  if (follow.value && log.value) log.value.scrollTop = log.value.scrollHeight
})
</script>

<template>
  <section class="op vg-glass" aria-labelledby="op-title" data-testid="operation">
    <header class="op__head">
      <component :is="running ? LoaderCircle : operation.state === 'succeeded' ? CircleCheck : CircleX" :size="18" aria-hidden="true" :class="['op__icon', `op__icon--${operation.state}`, { spin: running }]" />
      <h2 id="op-title" class="op__title">{{ title }}</h2>
      <span class="op__time">{{ seconds(elapsed) }}</span>
    </header>
    <div v-show="open" id="op-body" class="op__body">
    <p class="op__cmd"><code>make -C {{ operation.lab }} {{ operation.action }} RUNTIME=podman</code></p>
    <pre ref="log" class="op__log" tabindex="0" aria-label="Output of make, secrets redacted" @scroll="onScroll">{{ (operation.lines ?? []).join('\n') || (running ? 'Waiting for output…' : 'make printed nothing.') }}</pre>
    </div>
    <footer class="op__actions">
      <button v-if="!running && operation.state !== 'succeeded'" type="button" class="primary-button" @click="emit('retry', operation)">
        <RotateCcw :size="14" aria-hidden="true" /> Retry {{ operation.action === 'up' ? 'start' : 'stop' }}
      </button>
      <button type="button" class="secondary-button" :aria-expanded="open" aria-controls="op-body" data-testid="toggle-output" @click="open = !open">{{ open ? 'Hide output' : 'Show output' }}</button>
      <button v-if="!running" type="button" class="secondary-button" @click="emit('dismiss')">Dismiss</button>
    </footer>
  </section>
</template>
