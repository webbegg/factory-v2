# Guardrails

What the factory lets agents, branch code and the board do, and what it checks
after them. [SECURITY.md](../SECURITY.md) says how to report a way around any of
this; [usage.md](usage.md) covers everyday use.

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
