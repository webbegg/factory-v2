<div align="center">

# factory-v2

**Label a GitHub issue; get back a reviewed, gated, merged pull request, or one concrete question.**

factory-v2 is an issue-to-PR software factory you run inside a project: a Bun CLI and a local
web board. Issues labeled `factory` go through a fixed pipeline of Claude agents (intake,
spec, build, review, approval) around your own checks, and end as a merged pull request or
as a job that waits on you with one clear question. The orchestrator is plain TypeScript;
only the judgment steps are agents, and every step leaves a file you can read.

[![ci](https://github.com/webbegg/factory-v2/actions/workflows/ci.yml/badge.svg)](https://github.com/webbegg/factory-v2/actions/workflows/ci.yml)
![Bun 1.4](https://img.shields.io/badge/bun-1.4-black)
![platform: macOS | Linux](https://img.shields.io/badge/platform-macOS%20%7C%20Linux-lightgrey)
![status: pre-1.0](https://img.shields.io/badge/status-pre--1.0-yellow)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/factory-board-dark.png">
  <img alt="The factory board: jobs moving through intake, spec, build, review, approve, needs you and done" src="docs/images/factory-board-light.png" width="800">
</picture>

</div>

> [!NOTE]
> factory-v2 is pre-1.0 (version 0.1.0) and changes as it is used. It pushes branches and
> merges pull requests on the repository you point it at, so start with `"concurrency": 1`
> (`factory init` writes 3), protect the base branch on GitHub, and read every PR until you trust it.

## Why use it

Coding agents can write a change; getting from an issue to a merged PR you would have
accepted yourself takes more: a spec, checks that branch code can't edit, reviewers held to
the commit they judged, a decision on merging, and a record of who did what. factory-v2 is
that pipeline, with you as the place it stops when it shouldn't decide alone.

- **Deterministic around the agents.** The stage machine is TypeScript, and each move is
  justified by files on disk. Agents run only the judgment steps: intake, spec, build, the
  reviews and the approval.
- **Your checks decide.** The gate runs `.factory/checks.sh` as committed on
  `origin/<base>`, and fails a branch that touches `.factory/` or any other protected path.
  A merge syncs with the base and gates again first, and happens only through `gh pr merge`.
- **Reviewers by risk and surface.** Intake rates each change's risk and the surfaces it
  touches, and the config routes it to reviewers and models from that: UX and UI reviewers
  for UI changes, a security reviewer for security ones. Each verdict is recorded against
  the commit it judged.
- **You keep the last word.** An approver that isn't sure escalates: the PR is marked ready
  and the board's Inbox offers Merge, Send feedback, Reject or Already merged. A job that
  reaches its budget (`jobBudgetUsd`) comes to you too, and feedback or Merge gives it another.
- **Everything is on disk.** Every step writes one markdown file in `.factory/jobs/<job>/`,
  plus an `events.jsonl` and a `provenance` block, so a stopped factory resumes where it was
  and every decision can be traced.
- **Agents on a short leash.** Each agent may write only its own file, its shell is guarded,
  secrets are kept out of `checks.sh`, and an opt-in sandbox confines every agent shell and
  the gate. Turns, minutes and dollars are capped per agent run, and dollars and rounds per
  job.

## A tour

| | |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/factory-job-dark.png"><img alt="A job waiting on a decision, with its files and round" src="docs/images/factory-job-light.png"></picture> **A job**: the decision it waits on, every file its steps wrote, and its rounds | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/factory-inbox-dark.png"><img alt="The Inbox: jobs waiting on you and on the issue's author" src="docs/images/factory-inbox-light.png"></picture> **Inbox**: what waits on you, and the questions sent to the issue's author |

The images are the board in fixture mode (`FACTORY_FIXTURES=1`), which serves the sample jobs in
[`fixtures/board/`](fixtures/board).

## Quick start

You need [Bun](https://bun.sh) 1.4.4 or later and git. To look at the board, that is all: its
fixture mode serves sample jobs from [`fixtures/board/`](fixtures/board), runs no `gh`, git
or Claude, writes nothing and needs no token.

```sh
git clone https://github.com/webbegg/factory-v2
cd factory-v2
bun install

FACTORY_FIXTURES=1 bun run dev --port 3000   # then open http://localhost:3000
```

To run it on a real project you also need an authenticated
[`gh`](https://cli.github.com/) that can push to the repo, and
[Claude Code](https://github.com/anthropics/claude-code) 2.1.257 or later (the agents run
through it). Optional: `agent-browser`, so the UX and UI reviewers can look at pages, and,
for the agent sandbox on Linux, `bubblewrap`, `socat` and `ripgrep` (macOS has
`sandbox-exec` built in).

```sh
bun run build                                  # once, in this package
cd ~/code/my-project
bun ~/code/factory-v2/bin/factory.ts init      # .factory/ with prompt addenda, .gitignore lines, GitHub labels
# review .factory/checks.sh: lint, typecheck, tests, build; it must pass on main
bun ~/code/factory-v2/bin/factory.ts doctor    # runs checks.sh on origin/main, checks mergeMethod, AGENTS.md
bun ~/code/factory-v2/bin/factory.ts           # opens the printed board URL, http://localhost:4400/?token=…
```

Then label an issue `factory` and press **Run queue**: the board starts paused, and reads the
labelled issues each time you run the queue and when a job ends. **New request** (`/new`)
files a `factory` issue from the board, screenshots included. The board's **Setup** page (`/setup`) runs the same checks as
`factory doctor` and can run `factory init` for you.

| Command | |
|---|---|
| `factory [ui] [--port n] [--no-open]` | the board: run the queue, follow jobs, answer what waits on you |
| `factory run [issue]` | headless: drain the queue (or one issue) and exit |
| `factory status` | jobs, stages, PRs, cost, factory version |
| `factory init` / `factory doctor` | set up / check a project (also on the board's Setup page) |
| `factory --version` / `-v` | print the factory version |

`factory` here is `bun <path to factory-v2>/bin/factory.ts`, run from the project's
directory. Commit and push `.factory/config.json` and `.factory/checks.sh`: the gate and the
agents use the copies on `origin/<base>`, never the working copy.
[docs/usage.md](docs/usage.md) covers configuration, prompt overrides, limits, CI waits and
deciding on escalated jobs.

## How it works

```
issue ─► intake ─┬─ NEEDS-INFO → asks the author on the issue, waits
                 ├─ REJECT     → says why on the issue
                 ▼ ACCEPT (maybe rescoped; risk + surfaces)
route → spec → build → gate (.factory/checks.sh) ─FAIL→ build
                         ▼ PASS
                       reviewers (code; + ux/ui on UI; + security) ─CHANGES→ build
                         ▼ all PASS
                       approver ─ APPROVE  → sync with base, gate again, gh pr merge
                                │            └ conflict with base → build while rounds remain
                                └ ESCALATE → PR ready, you decide (merge, feedback, reject)
```

Intake accepts, rescopes, rejects or asks the issue's author a question, and names the
change's risk and the surfaces it touches; routing picks the reviewers and models from that.
The builder works in its own git worktree and opens a draft PR. Each failed gate or review
sends the job back to the builder, for a limited number of rounds (`maxRounds`). A merge also waits for GitHub CI on the
gated commit, unless `ci.wait` is false. The board shows every job live: columns per stage, each job's
files and agent output, an Inbox of what waits on you, an activity feed,
setup, and a Settings page whose changes apply to the running engine. A job can be
cancelled, resumed or retried from its panel, and a rejected one run again.

## What's inside

| Path | What it is |
| --- | --- |
| [`bin/factory.ts`](bin/factory.ts) | The `factory` CLI entry point |
| [`server/factory/`](server/factory) | The engine, plain TypeScript: stage machine, store, queue, gate, merge, orchestrator, `gh` and git adapters, setup and doctor |
| [`server/factory/agents/`](server/factory/agents) | The agents' built-in prompts and the Claude Agent SDK runner with its write and shell guard |
| [`server/api/`](server/api) | The board's API routes, over the running factory |
| [`server/middleware/`](server/middleware) | The local-only and session checks, and fixture mode's refusal of writes |
| [`app/`](app) | The board: a Nuxt UI single-page app |
| [`fixtures/board/`](fixtures/board) | The sample project that fixture mode serves |
| [`.factory/`](.factory) | The factory's own config and `checks.sh` for this repository |

## Testing

```sh
bun test                                   # engine and UI helpers
bun run lint && bun run typecheck && bun run test && bun run build   # everything, as .factory/checks.sh runs it
```

The engine's tests use the fakes in
[`server/factory/testing.ts`](server/factory/testing.ts) instead of real `gh`, git remotes
or Claude, so they run offline and need no credentials. The tests that start the real
sandbox run by default on macOS and are skipped elsewhere; `FACTORY_REAL_SANDBOX=1` turns them
on, `FACTORY_REAL_SANDBOX=0` turns them off, and they always skip inside the sandbox itself
(`SANDBOX_RUNTIME=1`). CI runs lint, typecheck, tests and build on macOS and Ubuntu, with the
real-sandbox tests required on macOS.

## Status and platforms

- **Pre-1.0.** The package is version 0.1.0 and not published; run it from a clone.
  Configuration and the files a job writes can still change.
- **macOS and Linux.** CI runs on both. The opt-in sandbox is verified on macOS only: on Linux
  it needs nested user namespaces, which GitHub's hosted Ubuntu runners refuse, so it is
  untested there. Windows isn't tested, and the sandbox doesn't support it.
- **Built on Claude Code.** The agents run through the Claude Agent SDK and need Claude Code
  2.1.257 or later; `factory doctor` checks the version.

## Documentation

- [docs/usage.md](docs/usage.md): setting up a project, the board, escalated jobs,
  configuration, limits, CI waits and job records
- [docs/guardrails.md](docs/guardrails.md): what agents, branch code and the board may do,
  the sandbox, the gate, and the board's session checks
- [AGENTS.md](AGENTS.md): how the code is laid out and the repo's rules, written for coding
  agents and useful to humans
- [SECURITY.md](SECURITY.md): reporting a vulnerability, and the boundaries that matter most

## Contributing

factory-v2 is a personal project. Issues are welcome: bug reports, feature requests and
questions. Pull requests from outside are not accepted (only collaborators can open them), so
if you have a fix in mind, describe it in an issue. [CONTRIBUTING.md](CONTRIBUTING.md) says how
to file a good one. Security reports go through [SECURITY.md](SECURITY.md), not public issues.

## License

[MIT](LICENSE). The board started from the Nuxt UI starter template, whose copyright notice is
kept in the license.

## Acknowledgements

factory-v2 runs its agents on the
[Claude Agent SDK](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk) and
[Claude Code](https://github.com/anthropics/claude-code), and sandboxes the gate with
[@anthropic-ai/sandbox-runtime](https://www.npmjs.com/package/@anthropic-ai/sandbox-runtime).
The board is built with [Nuxt](https://nuxt.com) and [Nuxt UI](https://ui.nuxt.com), starting
from the [Nuxt UI starter template](https://github.com/nuxt-ui-templates/starter), with
[Tailwind CSS](https://tailwindcss.com) and icons from [Lucide](https://lucide.dev) and
[Simple Icons](https://simpleicons.org). It runs on [Bun](https://bun.sh) and talks to GitHub
through the [GitHub CLI](https://cli.github.com/).
