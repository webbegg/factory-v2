# Contributing to factory-v2

factory-v2 is a personal project. Issues are welcome; pull requests from outside are not
accepted (the repository only lets collaborators open them). If you have a fix in mind,
describe it in an issue, with the code if it helps, and it can land from there.

## Filing an issue

- **A bug?** Use the bug report form. Include the smallest steps that show it, the commit
  (`git rev-parse --short HEAD`), your platform, and your `bun --version` and
  `claude --version`. For a job that went wrong, the job's files in `.factory/jobs/<job>/`
  say more than a description: the step's markdown file, `job.json` and `events.jsonl`.
  Read them before you paste them, and leave out anything private from your project. For
  something on the board, say whether it also happens in fixture mode (below).
- **A feature you need?** Use the feature request form, and say what you are running the
  factory on and where it gets in the way.
- **A bug in Claude Code itself?** If it reproduces in
  [Claude Code](https://github.com/anthropics/claude-code) without the factory, report it
  there.
- **A security problem?** Never in a public issue: see [SECURITY.md](SECURITY.md).

## Building it locally

You need [Bun](https://bun.sh) 1.4 or later. To try the board without a project, GitHub or
Claude:

```sh
bun install
FACTORY_FIXTURES=1 bun run dev --port 3000   # sample jobs from fixtures/board/; every write is refused
```

`bun run dev` without `FACTORY_FIXTURES` serves the board for the project in
`FACTORY_PROJECT` (or the current directory) and prints a `?token=` URL to open. Never point
it at a project a running factory is working on.

The checks, the same ones `.factory/checks.sh` and CI run:

```sh
bun run lint && bun run typecheck && bun run test && bun run build
```

`bunx eslint --fix <paths>` fixes the style rules. Engine tests use the fakes in
`server/factory/testing.ts`, so they need no `gh`, git remote or Claude; the tests that start
the real sandbox run on macOS and skip elsewhere unless `FACTORY_REAL_SANDBOX=1`.

## Conventions

The full list is in [AGENTS.md](AGENTS.md); it is written for coding agents but explains how
the code is laid out for anyone reading it.

## License

factory-v2 is [MIT](LICENSE) licensed.
