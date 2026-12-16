# DESIGN: Lab Index

The dashboard follows **Vault daylight glass**, the house system of every
Vault project (canonical: Arcanium, `docs/frontend/config/DESIGN.md`).
`ui/app/assets/css/main.css` is the system's `vault-glass.css` (the copy
vault_pipeline ships, with its comments free of em dashes);
`ui/app/assets/css/index.css` holds this page and uses only its tokens.

## Identity

- One page, one job: a rack of the labs next door, each with two buttons.
- The ink hero counts what runs, what is stopped and what needs a look.
- Each card carries **rack lights**: one per container its prefix matches,
  green while it runs, amber when unhealthy, dim when stopped. The sentence
  next to them says the same in words.
- The prefix is the lab's name plate, in JetBrains Mono.
- Make's own output is shown as it comes, redacted, in a mono well.
  A run that ended more than five minutes ago folds to one line with its age.
- Order: busy, then needs a look, then running, then stopped; by title within each.
- A running lab's first address is its **Open** button; a stopped lab lists
  its addresses as text under "When running". Health, API, callback and
  metrics addresses are not shown.
- The hero states the Podman machine's free disk and memory (`podman info`);
  under 10 GB or 10% free disk reads "running low" in amber.

## Status

Colour, icon and word always travel together (brief D15). Text tokens hold
AA on their own tint.

| State | Word | Icon | Text / tint |
| --- | --- | --- | --- |
| running | Running | circle-check | `--vg-healthy` on `--vg-healthy-bg` |
| stopped | Stopped | circle-stop | `--vg-text-secondary` on `--vg-bg-neutral` |
| starting, stopping | Starting, Stopping | loader (spins; still with reduced motion) | `--vg-action-bright` on blue 12% |
| partial | Partial | triangle-alert | `--vg-pending` on `--vg-pending-bg` |
| stale (added to any state) | Stale | clock | `--vg-pending` on `--vg-pending-bg` |
| dormant (added to stopped) | Dormant | hourglass | `--vg-pending` on `--vg-pending-bg` |
| failed | Failed | circle-x | `--vg-critical` on `--vg-critical-bg` |
| unknown | Unknown | circle-help | `--vg-text-dim` on neutral, dashed border |

"Need a look" counts partial, failed, stale, dormant and unknown labs. A lab is
dormant when it has been off longer than `VLIX_DORMANT_DAYS` (32, the labs'
768 h token period); its card says to expect a token recovery. Unknown is
never counted as stopped or running.

## Markers

Each card lists what the lab is built with, as the house markers of the
articles and Slack drops: a coloured dot and the tool's name, never the dot
alone. The dot is decorative (`aria-hidden`); the list is labelled "Built with".
Tint 9%, border 30% of the hue; text is `--vg-text-primary`.

| Marker | Word | Hue | Found by |
| --- | --- | --- | --- |
| purple | Terraform | `--vg-hue-violet` | a `terraform/` folder or a top-level `*.tf` |
| yellow | Vault | `--vg-hue-yellow` (#ca8a04) | "Vault" in the README, docs or compose files |
| red (Red Hat) | Ansible | `--vg-hue-red` | `ansible/`, `ansible.cfg` or `playbooks/` |
| blue | IBM Verify | `--vg-hue-blue` | "IBM Verify" in the README, docs or compose files |

## Footer

The house footer (vault_reference, vault_pki, Durin, vault_codex), sticky at
the bottom so it is always in view: the signature, one line for the portal,
its verbs (Find, Start, Watch, Stop) and the GitHub, X, LinkedIn and Medium
links. On a phone (640 px and below) it keeps only the signature and links.

## Rules kept

- One dark pane per page (the hero); no gradient text, no coloured side
  rails, no emoji. Icons from `@lucide/vue`.
- Fonts are self-hosted files (`assetsInlineLimit: 0`), so the CSP keeps
  `font-src 'self'` and `style-src 'self'`; no inline `style` attributes.
- Motion: the system's 180 ms hover and press, the live dot and the busy
  spinner; `prefers-reduced-motion` stops both animations.
- Phone (390 px): one column, tiles stay three across, no horizontal scroll.
