<script setup lang="ts">
import { Play, Square, RotateCcw, ExternalLink, FileText, Hourglass } from '@lucide/vue'
import { ago, days, type Lab, type Operation, type Tool } from '~/composables/labs'

const props = defineProps<{ lab: Lab; operation: Operation | null; offline: boolean; now: number; dormantDays: number }>()
defineEmits<{ start: [Lab]; stop: [Lab] }>()

const busy = computed(() => props.operation?.state === 'running')
const failedLast = computed(() => props.lab.lastOperation && ['failed', 'timed-out'].includes(props.lab.lastOperation.state) ? props.lab.lastOperation : null)
const canStart = computed(() => ['stopped', 'unknown', 'failed'].includes(props.lab.status))
const canStop = computed(() => ['running', 'partial', 'unknown', 'failed'].includes(props.lab.status))
const why = computed(() => {
  if (props.offline) return 'The controller is offline.'
  if (busy.value && props.operation) {
    const verb = props.operation.action === 'up' ? 'starting' : 'stopping'
    return props.operation.lab === props.lab.id ? `This lab is ${verb}.` : `Wait: ${props.operation.lab} is ${verb}.`
  }
  return ''
})
const host = (u: string) => u.replace(/^https?:\/\//, '').replace(/\/$/, '')
// Something answers only while containers run: then the first address is the way in.
const live = computed(() => ['running', 'partial'].includes(props.lab.status))
// One address per host as shown (a README may list http and https of the same one).
const urls = computed(() => props.lab.urls.filter((u, i, all) => all.findIndex((v) => host(v) === host(u)) === i))
const entry = computed(() => (live.value ? urls.value[0] ?? null : null))
const others = computed(() => (entry.value ? urls.value.slice(1) : urls.value))
const headingId = computed(() => `lab-${props.lab.id}`)
// The house markers (Terraform, Vault, Red Hat, IBM) as coloured dots with a word: never colour alone.
const TOOL_NAMES: Record<Tool, string> = { terraform: 'Terraform', vault: 'Vault', ansible: 'Ansible', ibm: 'IBM Verify' }
</script>

<template>
  <article class="lab vg-glass" :aria-labelledby="headingId" :data-lab="lab.id">
    <header class="lab__head">
      <div class="lab__names">
        <h3 :id="headingId" class="lab__title">{{ lab.name }}</h3>
        <p class="lab__meta">
          <code class="lab__prefix" :title="lab.prefixSource === 'portal' ? 'prefix from config/prefixes.json' : 'prefix from the lab\'s own notes'">{{ lab.prefix }}</code>
          <span v-if="lab.name !== lab.id" class="lab__dir">{{ lab.id }}</span>
          <span v-if="lab.prefixSource === 'portal'" class="lab__dir">prefix set by the portal</span>
        </p>
      </div>
      <StatusPill :status="lab.status" :stale="lab.stale" :dormant="lab.dormant" />
    </header>

    <ul v-if="lab.tools?.length" class="lab__tools" aria-label="Built with" data-testid="tools">
      <li v-for="t in lab.tools" :key="t" :class="`lab__tool lab__tool--${t}`" :data-tool="t"><span class="lab__dot" aria-hidden="true"></span>{{ TOOL_NAMES[t] }}</li>
    </ul>

    <p v-if="lab.description" class="lab__desc">{{ lab.description }}</p>

    <RackLights :running="lab.counts.running" :other="lab.counts.other" :unhealthy="lab.counts.unhealthy" :unknown="lab.status === 'unknown'" />
    <p v-if="lab.status === 'stopped' && lab.lastUpAt" class="lab__seen" data-testid="last-up">Last up {{ ago(lab.lastUpAt, now) }}</p>

    <p v-if="lab.dormant && lab.lastUpAt" class="lab__dormant" role="note" data-testid="dormant">
      <Hourglass :size="14" aria-hidden="true" />
      <span>Off for {{ days(now - lab.lastUpAt) }} days, longer than lab tokens live ({{ dormantDays }} days). Expect <code>make up</code> to need a token recovery first.</span>
    </p>

    <p v-if="failedLast" class="lab__failure" role="note">
      make {{ failedLast.action }} {{ failedLast.state === 'timed-out' ? 'timed out' : `failed with exit code ${failedLast.exitCode ?? 'none'}` }}.
    </p>

    <ul v-if="others.length || lab.readme" class="lab__links" data-testid="links">
      <li v-if="!live && others.length" class="lab__when">When running:</li>
      <li v-for="u in others" :key="u">
        <a v-if="live" :href="u" target="_blank" rel="noopener noreferrer"><ExternalLink :size="12" aria-hidden="true" />{{ host(u) }}<span class="sr-only"> (opens in a new tab)</span></a>
        <span v-else class="lab__addr">{{ host(u) }}</span>
      </li>
      <li v-if="lab.readme">
        <a :href="`vscode://file${encodeURI(lab.readme)}`"><FileText :size="12" aria-hidden="true" />README<span class="sr-only"> for {{ lab.name }}, in VS Code</span></a>
      </li>
    </ul>

    <footer class="lab__actions">
      <a v-if="entry" :href="entry" target="_blank" rel="noopener noreferrer" class="primary-button lab__open" data-testid="open">
        <ExternalLink :size="14" aria-hidden="true" /> Open {{ host(entry) }}<span class="sr-only"> (opens in a new tab)</span>
      </a>
      <button v-if="canStart" type="button" class="primary-button" :disabled="busy || offline" data-testid="start" @click="$emit('start', lab)">
        <component :is="failedLast?.action === 'up' ? RotateCcw : Play" :size="14" aria-hidden="true" />
        {{ failedLast?.action === 'up' ? 'Retry start' : 'Start lab' }}<span class="sr-only"> {{ lab.name }}</span>
      </button>
      <button v-if="canStop" type="button" class="secondary-button" :disabled="busy || offline" data-testid="stop" @click="$emit('stop', lab)">
        <component :is="failedLast?.action === 'down' ? RotateCcw : Square" :size="14" aria-hidden="true" />
        {{ failedLast?.action === 'down' ? 'Retry stop' : 'Stop lab' }}<span class="sr-only"> {{ lab.name }}</span>
      </button>
      <p v-if="why" class="lab__why">{{ why }}</p>
    </footer>
  </article>
</template>
