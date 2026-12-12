# Security

## Reporting a vulnerability

Please don't open a public issue. Report it privately through
[GitHub's private vulnerability reporting](https://github.com/webbegg/factory-v2/security/advisories/new),
with what you found, how to reproduce it, and what it lets an attacker do. You'll get a reply as
soon as possible, and credit in the fix if you want it.

## What matters most

factory-v2 is pre-1.0 and only the latest `main` gets fixes. It runs agents and branch code on
your machine, as you, with your `gh` and Claude credentials, so these are the boundaries we care
about most ([docs/guardrails.md](docs/guardrails.md) has the details):

- **The board.** It listens on `127.0.0.1` and refuses foreign `Host` headers, API calls from
  any other origin (other localhost ports included, where job dev servers run branch code) and
  non-JSON writes. Every API call needs a per-run session cookie, set from the URL `factory`
  prints, and every write also needs the printed token in an `X-Factory-Session` header. The
  tokens live only in the factory's memory, never in a file or in the environment agents and
  `checks.sh` inherit. A way to read or write the board's API without them, from a web page, a
  dev server or a branch's tests, is a vulnerability.
- **Agents.** Issue text reaches agents only as quoted data, with comments from the author and
  the operator only. Each agent may write only its own file, and its shell is guarded: no
  agent may merge, ready, close or review a PR, write to GitHub through `gh`, or touch git
  config. After every agent the factory checks what it changed and puts back or refuses the
  rest. The guard reads commands and is not a sandbox; a way for an agent to change job state,
  another agent's records or a verdict, or to get a PR merged around the approver, is a
  vulnerability.
- **The sandbox.** With `sandbox.enabled`, every agent shell and the gate's `checks.sh` run in
  a sandbox that can't write the repo's `.git` or your home, reaches only the npm registry and
  the configured `domains`, and hides secret-named environment variables and credential files
  (`gh` config, SSH, cloud and Claude credentials, `~/.factory`). A way out of it is a
  vulnerability. It is verified on macOS; on Linux it is untested.
- **Secrets.** `checks.sh` always runs without environment variables named like secrets, so
  branch code never sees the factory's credentials. Text the factory posts on GitHub or shows
  as an error has credentials in URLs and GitHub and Anthropic tokens masked. A path that leaks
  one is a vulnerability.
- **The gate and merges.** The gate runs `checks.sh` as committed on `origin/<base>`, and fails
  a branch that changes `.factory/` or another protected path. Merges happen only through
  `gh pr merge`, after a re-sync and a second gate against the current base. A branch that
  changes what the gate runs, or a merge that skips the gate, is a vulnerability.
- **Attachments.** Screenshots sent from the board are checked (PNG, JPEG or WebP, at most 5
  per message, 5 MB each) and uploaded to GitHub as attachments of the project's repository.
  Anyone who can see the repository can open them; that is by design, not a vulnerability.
