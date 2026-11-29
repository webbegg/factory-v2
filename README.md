# factory

An issue-to-PR software factory you run inside a project. Label GitHub issues
`factory`, start `factory`, and a fixed pipeline of agents takes each issue from
intake to a merged pull request, or hands it to you with one concrete question.
The board shows every job live.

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

The board's **Inbox** lists what waits on you: escalated (needs-human) jobs and
stalled jobs, each once. Jobs whose intake asked the issue's author a question
are listed apart, under "Waiting on the author", and don't count. The tab title
shows that count, e.g. `(2) Factory`, as does the Inbox badge in the header.
Browser notifications for a job that newly needs your call or stalls are opt-in:
turn them on in Settings, which is the only place the browser asks for
permission. The choice is kept per browser, and notifications arrive only while
the board is open.

The orchestrator is deterministic TypeScript; only the judgment steps are
agents (Claude Agent SDK). Every step writes one markdown file in
`.factory/jobs/<job>/`, so a stopped factory resumes where it was.

## Requirements

Bun ≥ 1.4, git, an authenticated [`gh`](https://cli.github.com/) that can push
to the repo, and Claude Code ≥ 2.1.257 (the agents run through it). Optional:
`agent-browser`, so the UX and UI reviewers can look at pages (not under the
sandbox, below), and for the agent sandbox on Linux, `bubblewrap`, `socat` and `ripgrep`
(macOS has `sandbox-exec` built in).

## Use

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

The **New request** form and a job's feedback / answer box accept screenshots:
**Add screenshot** captures one frame of a screen or window, and you can paste
or drop images too. Up to 5 images per message, 5 MB each, PNG, JPEG or WebP.
They are uploaded when you send and appended to the text as markdown images.

| Command | |
|---|---|
| `factory [ui] [--port n] [--no-open]` | the board: run the queue, follow jobs, answer what waits on you |
| `factory run [issue]` | headless: drain the queue (or one issue) and exit |
| `factory status` | jobs, stages, PRs, cost, factory version |
| `factory init` / `factory doctor` | set up / check a project (also on the board's Setup page) |
| `factory --version` / `-v` | print the factory version |

Start with `"concurrency": 1` in `.factory/config.json` and read every PR until
you trust it. Commit and push `.factory/config.json`, `.factory/checks.sh` and any
`.factory/agents/<agent>.md` prompt overrides and `.factory/agents/<agent>.append.md`
addenda: the gate and the agents use the copies on `origin/<base>`, never the
working copy; job state and worktrees are gitignored. An override replaces the
built-in prompt; an addendum is added after it under a `## This project` heading,
so the factory's own rules stay. The override wins if both exist, an addendum
that is only HTML comments is ignored, and `factory init` scaffolds commented
addenda for intake, approver and the security, ui and ux reviewers. The board's Settings page edits `.factory/config.json` and applies
it to the running factory without a restart; the change still needs committing.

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
Stopping the factory aborts running agents and checks; a job stopped that way
is not marked as failed and resumes on the next start. Cancel on the board
pauses a job instead of stalling it. The pause is kept in the job, so it stays
paused, showing Resume, until you click it, across restarts too.

A rejected job can be run again from its panel on the board (**Run again**).
Its folder is kept as `.factory/jobs/<id>.rejected-<n>` and no longer counts as
a job, so the issue gets a fresh job, with a new number, on the next drain or
Run issue. Run again doesn't touch labels: the issue needs the `factory` label
to get that new job.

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

Running one issue (**Run issue** on the board, or **Run it now** on New request)
while every slot is busy queues it: the board shows it as queued, and it starts on
its own when a slot frees up, ahead of what the drain would pick. The queue lives
in the running factory and is not kept across a restart.

## Guardrails

- Only issues labeled `factory` run; labels need triage access. Issue text
  reaches agents only as quoted data in `issue.md`, with comments from the
  author and the operator only.
- Each agent may write only its own file (the builder: its worktree and
  `build.md`); other Write/Edit calls are denied. Their shell is guarded too:
  no agent may merge, ready, close or review a PR, write to GitHub through
  `gh`, or pass or change git config; read-only agents run only git reads, and
  the builder pushes only by naming its own branch, without force. The guard
  reads commands, it is not a sandbox: a shell that writes files or builds a
  command it can't read still runs as you (unless the sandbox below is on), so
  protect the base branch on GitHub. After every agent the factory also checks what it changed: any job
  file other than its report (links included, `events.jsonl` too), the job's
  routing, stage, error and provenance in `job.json` or the review and decision records, or a report whose verdict differs
  from the agent's reply, is put back or refused and the job stalls, and so does an agent that only reads but
  moved the branch or left uncommitted files. Reviewers run one after another,
  so each can be held to its own verdict.
- Opt-in sandbox: `"sandbox": { "enabled": true, "domains": [], "maxFileMB": 10 }` in
  `.factory/config.json` runs every agent's shell in the Claude Agent SDK
  sandbox and the gate's `checks.sh` in the same sandbox runtime, and an agent
  run or a gate fails if the sandbox can't start (`doctor` says whether it can). A shell may write the agent's own files and its working
  folder, the job's worktree (the SDK always allows that; after a read-only
  agent the factory still checks that HEAD didn't move and no files were
  left). No shell may write the repo's `.git`, which the SDK would otherwise
  open to a shell in a worktree, so no agent can move refs, plant objects or
  redirect git. The builder therefore doesn't commit, push or open its PR:
  it leaves its changes in the worktree, and each time it stops the factory
  commits all of them (titled from the `# Build:` line of `build.md`, refused
  while conflict markers, nested repositories or files over `maxFileMB` are
  left), pushes the branch and opens the draft PR.
  On a conflict round the factory starts the merge and the builder resolves
  the conflicted files. Only the builder reaches the network, and only for
  packages: the npm registry and the hosts in `domains`, never GitHub. The
  builder and the UX and UI reviewers may bind local ports for dev servers.
  Every environment variable named like a secret (the gate's rule below) and
  the files the gate hides (`gh` config, SSH, cloud and Claude credentials,
  `~/.factory`) are hidden from every shell. The
  factory names refs in full (`refs/remotes/origin/<base>`) whether the
  sandbox is on or not. Verified on macOS (CI runs the sandbox tests there). On
  Linux it also needs nested user namespaces for its seccomp step, which
  GitHub's hosted Ubuntu runners refuse (`apply-seccomp: … nested userns is
  capability-restricted`), so it is untested there. There is no browser
  under the sandbox, since Chrome can't start in it: agents that view pages are
  told to read the code and `curl` their dev server. For agents the sandbox
  covers shells only; Write and Edit stay with the guard above. The gate's
  `checks.sh`, the builder's code at work, may write the worktree, its own
  temp folder and a package cache kept per worktree (outside the repo, so it
  can't poison yours), and nothing else: not `.git`, not your home. It reaches
  the npm registry and `domains` only, may bind local ports for tests, and
  never sees secrets (nor Claude's or the factory's own files). Binding local
  ports also lets it, like the builder, connect to any port on localhost,
  the board's included: the sandbox can't single one port out, but the board's
  API requires a per-run session cookie set from the URL `factory` prints, so
  a local process that sends no `Origin` gets a 403. A repo's own tests that start this sandbox can't, inside
  it: skip them when `SANDBOX_RUNTIME=1`, as factory-v2's do.
- The gate runs `checks.sh` as committed on `origin/<base>`, fetched right before, and fails a branch that adds,
  edits, deletes or renames a file under `protectedPaths` (default
  `.factory/checks.sh`, `.factory/config.json`, `.github/*`) or anywhere in
  `.factory/`, which is always protected. Merges happen only through `gh pr merge`, after a re-sync
  and a second gate, and only while `origin/<base>` is still the base that
  gate ran against, checked again right before `gh pr merge`. The factory never deploys.
- `checks.md` and `merge-checks.md` start with `GATE:`, `COMMIT:` (the
  worktree HEAD) and `BASE:` (the `origin/<base>` sha the checks ran against).
  The round gate skips `checks.sh` when the builder's last stop check
  (recorded in the factory's memory, never in a file an agent can write) or
  this round's `checks.md` passed on a clean worktree at the same HEAD and
  `BASE:`; the merge gate skips it only when the sync left HEAD unchanged and
  the round's `checks.md` passed against the current `origin/<base>`. A
  skipped run is written down with its source, only a PASS is reused, and
  protected paths are checked every time.
- After each reviewer and approver run the factory records the verdict, the
  worktree HEAD it judged, the `origin/<base>` sha and the round in
  `job.json` (`judged` per lens, `decided` for the approver), and writes
  `COMMIT:` and `BASE:` under the first line of `review-<lens>.md` and
  `decision.md`. Those lines are for you; the record in `job.json` is what
  counts. A lens whose last verdict was PASS on the HEAD under review now isn't
  run again: its new `review-<lens>.md` is a copy with `REUSED: round-<k>`
  naming the round it came from. A CHANGES, a PASS on another commit or a
  missing record runs the reviewer. `review → approve` needs every routed
  lens recorded on HEAD in this round, and `approve → merging` needs the
  decision recorded on HEAD in this round; either refuses naming both commits.
  Your Merge on an escalated job needs no record.
- `checks.sh` runs without environment variables named like secrets (`*TOKEN*`,
  `*SECRET*`, `*PASSWORD*`, `*API_KEY*`, `*CREDENTIAL*`, `AUTH`), so branch code
  never sees the factory's credentials; checks that need one must get it some
  other way. Text the factory posts on GitHub or shows as an error has
  credentials in URLs and GitHub/Anthropic tokens masked.
- The board listens on 127.0.0.1, refuses foreign `Host` headers, API calls
  from any other origin (other localhost ports included, where job dev servers
  run branch code) and non-JSON writes. Every API call, reads and the live
  stream included, also needs a session cookie: `factory` makes a random token
  each run, kept only in its memory (never in a file or the environment agents
  and `checks.sh` inherit), and prints `http://localhost:<port>/?token=<t>`.
  Opening that URL sets an `HttpOnly`, `SameSite=Strict` cookie and drops the
  token from the address bar, so a local process that sends no `Origin`, such
  as `curl` from a branch's tests, gets a 403. A browser without the cookie
  sees a page pointing to the terminal URL. Cookies are not scoped by port, so
  a job's dev server on `localhost` receives the board's cookie if you open it
  in the same browser. The cookie therefore carries a second random value, not
  the printed token, and is enough only for reads: every API write also needs
  the printed token in an `X-Factory-Session` header. The board's tab gets it
  from the landing redirect's `#token=` fragment, which never reaches a server,
  and keeps it in `localStorage`, which is per port.
- Attached screenshots are uploaded to GitHub as user attachments of the
  project's repository (the way `gh issue create --attach` does it); nothing is
  committed or released. Anyone who can see the repository can open them:
  everyone for a public repo, people with access for a private one. They are
  never deleted by the factory.

## Develop

```bash
bun test            # engine: state machine, queue, gate, merge, orchestrator
bun run lint && bun run typecheck
bun run dev         # board against FACTORY_PROJECT=/path/to/project
```

Engine: `server/factory/`. API: `server/api/`. Board: `app/`.
