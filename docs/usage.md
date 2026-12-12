# Running the factory

The reference for day-to-day use: setting a project up, the board, deciding on
escalated jobs, configuration, limits, CI, and the records each job keeps. The
[README](../README.md) has the short version; the trust boundaries are in
[guardrails.md](guardrails.md).

## Setting up a project

```bash
bun install && bun run build           # once, in this package
cd ~/code/my-project
bun ~/code/factory-v2/bin/factory.ts init     # .factory/, .gitignore lines, GitHub labels
# review .factory/checks.sh: lint, typecheck, tests, build; it must pass on main
bun ~/code/factory-v2/bin/factory.ts doctor   # runs checks.sh on origin/main, checks mergeMethod, AGENTS.md
bun ~/code/factory-v2/bin/factory.ts          # opens the printed board URL, http://localhost:4400/?token=…
```

`factory doctor` runs `checks.sh` as committed on `origin/<base>` in a
temporary worktree, the way the gate does (a red base fails every job), checks
that the repo allows the configured `mergeMethod`, and warns when `AGENTS.md`
(or `CLAUDE.md`) never mentions a port, since UX/UI reviewers need the
dev-server instructions to look at the app.

The board's **Setup** page (`/setup`) runs the same checks as `factory doctor`,
except the slow base run, which has its own **Run checks on base** button; it
can run `factory init` for you and shows `.factory/checks.sh`; it works before
the project has a `.factory/`.

| Command | |
|---|---|
| `factory [ui] [--port n] [--no-open]` | the board: run the queue, follow jobs, answer what waits on you |
| `factory run [issue]` | headless: drain the queue (or one issue) and exit |
| `factory status` | jobs, stages, PRs, cost, factory version |
| `factory init` / `factory doctor` | set up / check a project (also on the board's Setup page) |
| `factory --version` / `-v` | print the factory version |

## Configuration and prompts

Start with `"concurrency": 1` in `.factory/config.json` and read every PR until
you trust it. Commit and push `.factory/config.json`, `.factory/checks.sh` and any
`.factory/agents/<agent>.md` prompt overrides and `.factory/agents/<agent>.append.md`
addenda: the gate and the agents use the copies on `origin/<base>`, never the
working copy; job state and worktrees are gitignored. An override replaces the
built-in prompt; an addendum is added after it under a `## This project` heading,
so the factory's own rules stay. The override wins if both exist, an addendum
that is only HTML comments is ignored, and `factory init` scaffolds commented
addenda for intake, approver and the security, ui and ux reviewers. The board's
Settings page edits `.factory/config.json` and applies it to the running factory
without a restart; the change still needs committing.

## Limits

`limits` in `.factory/config.json` caps each `checks.sh` run (`checksMinutes`,
default 30; it and everything it started are killed) and each agent run
(`agentTurns`, default 300; `agentBudgetUsd`, default 15; `agentMinutes`,
default 45, its wall clock). A job that hits one stalls with the reason, like
any other failure. `jobBudgetUsd` (default 25) caps a whole job: once its
`costUsd` reaches it, the job goes to needs-human before its next builder,
reviewer or approver run, with the spend and the cap in `decision.md`.
Feedback or Merge from needs-human gives it a fresh `jobBudgetUsd` on top of
what it has spent. The Settings page edits `agentMinutes` and `jobBudgetUsd`;
the other limits stay as the file has them. An agent whose report is
missing or whose first line isn't valid is asked once more, with the error,
before the job stalls; `spec.md` must have a `## Acceptance criteria` section,
and a review without a verdict, or without the factory's record of the commit
it judged in this round, is removed and run again. A stalled job's error is kept
in its `job.json`, so it stays stalled across a restart until you retry it.
Retrying a job that stalled in the middle of a stage change doesn't repeat the
comments or labels that change already posted.

## Waiting for CI

`ci` in `.factory/config.json` makes a merge wait for GitHub CI on the gated
commit, between the push and `gh pr merge`. The factory polls that commit's
check runs and commit statuses every 15 seconds. When every check passed
(success, neutral or skipped), it merges. When any check failed, was cancelled
or timed out, the job goes to needs-human with the failing checks named. When
no check appeared within `startMinutes` (default 2) of the push, the commit has
no CI, so it merges and notes that in `round-N/merge-checks.md`. When checks are
still pending `minutes` (default 30) after the push, the job goes to
needs-human, naming them. `wait` (default `true`) set to `false` restores
merging right after the local gate. Merges run one at a time, so the next one
queues behind a job's CI wait, for up to `ci.minutes`. The board shows the job
as "merging: waiting for CI" meanwhile. Because the factory now waits, the base
branch's protection can require the CI check.

## Stopping, pausing and running again

Stopping the factory aborts running agents and checks; a job stopped that way
is not marked as failed and resumes on the next start. Cancel on the board
pauses a job instead of stalling it. The pause is kept in the job, so it stays
paused, showing Resume, until you click it, across restarts too.

A rejected job can be run again from its panel on the board (**Run again**).
Its folder is kept as `.factory/jobs/<id>.rejected-<n>` and no longer counts as
a job, so the issue gets a fresh job, with a new number, on the next drain or
Run issue. Run again doesn't touch labels: the issue needs the `factory` label
to get that new job.

Running one issue (**Run issue** on the board, or **Run it now** on New request)
while every slot is busy queues it: the board shows it as queued, and it starts on
its own when a slot frees up, ahead of what the drain would pick. The queue lives
in the running factory and is not kept across a restart.

## Deciding on an escalated job

On the board, an escalated job's panel shows the PR head GitHub reports and has
four actions sharing one text box, which only **Send feedback** requires:

- **Merge** overrides the escalation for that PR head: the factory syncs with
  the base, gates again, and merges through `gh pr merge`, as after an APPROVE.
  It writes `decision.md` as `APPROVE` with `BY: @<you>`, `OVERRIDE: yes`,
  `COMMIT: <the head you saw>` and `OVERRIDES: decision-<k>.md` (the archived
  ESCALATE, or `none`), then your text, if any, under `## Reason`. Merge is
  refused if the PR head moved since the panel showed it, and the job comes
  back to needs-human if the branch moved before the merge step's base sync
  (the factory's own sync doesn't count). Its card then reads "merged by
  override".
- **Already merged** is for a PR you merged on GitHub: the job moves to merged
  if GitHub shows it merged, and the action is refused otherwise.
- **Send feedback** sends the builder another round with your text. Text that
  reads like an approval ("merge", "merged", "go on", "lgtm") first asks
  "Did you mean Merge?", with Merge, Send as feedback anyway, or Back.
- **Reject** rejects the job, with your text as the reason if you gave one.

The board's **Inbox** lists what waits on you: escalated (needs-human) jobs and
stalled jobs, each once. Jobs whose intake asked the issue's author a question
are listed apart, under "Waiting on the author", and don't count. The tab title
shows that count, e.g. `(2) Factory`, as does the Inbox badge in the header.
Browser notifications for a job that newly needs your call or stalls are opt-in:
turn them on in Settings, which is the only place the browser asks for
permission. The choice is kept per browser, and notifications arrive only while
the board is open.

The **New request** form and a job's feedback / answer box accept screenshots:
**Add screenshot** captures one frame of a screen or window, and you can paste
or drop images too. Up to 5 images per message, 5 MB each, PNG, JPEG or WebP.
They are uploaded when you send and appended to the text as markdown images.

## How a merge happens

Gating again reuses the round gate's pass, without re-running
`checks.sh`, when the sync left HEAD unchanged and `origin/<base>` is still the
`BASE:` that pass recorded. A PR you merge by hand on GitHub moves its job to merged.
The factory reads the PR on GitHub before it acts on feedback, an answer, a
reject or a builder round: a PR already merged moves the job to merged, and a
PR closed on GitHub sends a builder round to needs-human and refuses feedback or
an answer (a reject still rejects, without closing the PR again). A `gh pr
merge` that fails while GitHub shows the PR merged, as when its response is
lost, ends in merged, noted in `merge-checks.md`.

Right before `gh pr merge` the factory fetches `origin/<base>` again. If it
moved since the merge gate (another merge landed during the CI wait, say), the
job syncs, gates, pushes and waits for CI again in the same round; each
earlier `merge-checks.md` stays as `merge-checks-<k>.md`. After two such
repeats a base that is still moving sends the job to needs-human. After a
`merge` or `squash` merge the factory compares the merge commit's tree with
the gated commit's; when they differ, or GitHub shows no merge commit, the
job goes to needs-human with both commits named. Nothing is ever reverted and
the branch is kept. Every merge leaves a record in `merge.md` and `job.json`
`merge`: `by` (`factory` after an APPROVE, `operator` after your Merge,
`external` for a PR merged outside the factory), the approved, gated, base
and merge commits, `treeVerified` (`null` for `rebase` and external merges),
`ci` (`passed`, `none-seen` or `off`) and any overrides. The merged sweep
skips a job whose `treeVerified` is `false`; it moves to merged only when you
act on it, and keeps its record.

## What each job records

Every step writes one markdown file in `.factory/jobs/<job>/`, so a stopped
factory resumes where it was.

Each job folder has an `events.jsonl`: one JSON line per stage change, agent
run (start and end, with model, round, seconds, cost and any error), gate and
merge attempt. Only the factory writes it. An `agent-start` line also has the
`sessionId` it resumes (null for a new session), the `attempt` (2 for a second
run in the same session), the worktree `head` (null at intake), the `base` sha,
and the system `prompt`'s `source` (`builtin`, `override` or `addendum`) and
`sha`. `gate` lines have the `commit` and `base` they checked; `merge` lines
have the `commit` and `base` that attempt's gate ran on, both null when it ran
no gate.

Each job's `job.json` has a `provenance` block, written once when the job is
created: the factory version and git sha (for the board, the sha when it
started), `claude --version`, the `origin/<base>` sha, sha256 prefixes of
`.factory/config.json` and `.factory/checks.sh` on that base, and whether the
sandbox was on. Jobs from before it have none. `factory status` shows the
version in its `factory` column (`-` for those jobs).
