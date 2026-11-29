import { describe, expect, test } from 'bun:test'
import { bashRefusal, NO_BROWSER, SANDBOX_BUILD, sandboxNote, sandboxSettings, toolRefusal } from './agents/runner'
import type { AgentTask } from './agents/runner'
import { SECRET_FILES as GATE_SECRET_FILES } from './gate-sandbox'

const BRANCH = 'factory/001-x'
const builder = (cmd: string) => bashRefusal(cmd, 'builder', BRANCH)
const reviewer = (cmd: string) => bashRefusal(cmd, 'reviewer-code', BRANCH)

describe('bashRefusal', () => {
  test('the builder pushes its own branch, and nothing else', () => {
    for (const ok of [
      'git push -u origin factory/001-x', 'cd /w && git push -q -u origin HEAD:factory/001-x',
      'git push origin HEAD:factory/001-x', 'git status && git log --oneline origin/main..HEAD'
    ]) expect(builder(ok)).toBeNull()
    for (const bad of [
      'git push origin master', 'git push origin HEAD:master', 'git push --force', 'git push -f origin factory/001-x',
      'git push --force-with-lease', 'git push origin +factory/001-x', 'git push origin --delete factory/002-y',
      'git push origin :factory/001-x', 'git push --all', 'git push --mirror', 'git push https://x/y.git factory/001-x',
      'git -C /repo push origin main', 'cd /w; git push origin main', 'bash -c "git push origin main"',
      // HEAD is whatever branch is checked out, so it must be named
      'git push origin HEAD'
    ]) expect(builder(bad)).toMatch(/may not|only/)
  })

  test('the builder stays on its branch', () => {
    for (const bad of ['git checkout -B main origin/main', 'git checkout -b other', 'git switch main', 'git branch -u origin/main', 'git branch -f main HEAD', 'git checkout --detach']) {
      expect(builder(bad)).toMatch(/stays on/)
    }
    expect(builder('git checkout -- src/a.ts')).toBeNull()
  })

  test('nobody merges, readies, closes or approves PRs, or writes to GitHub through gh api', () => {
    for (const bad of [
      'gh pr merge 9 --squash', 'gh pr ready 9', 'gh pr close 9', 'gh pr review 9 --approve', 'gh pr checkout 9',
      'gh api -X POST repos/o/r/pulls/9/merge', 'gh api --method=PUT repos/o/r/pulls/9/merge',
      'gh api repos/o/r/issues/1/labels -f labels=factory', 'gh api graphql -F query=@m.graphql',
      'gh issue edit 1 --add-label factory', 'gh label create x', 'gh workflow run ci', 'gh auth token',
      'gh secret list', 'gh repo delete o/r', 'gh alias set m "pr merge"'
    ]) {
      expect(builder(bad)).not.toBeNull()
      expect(reviewer(bad)).not.toBeNull()
    }
    for (const ok of ['gh pr view factory/001-x', 'gh pr diff 9', 'gh pr checks 9', 'gh api repos/o/r/pulls/9', 'gh issue view 1', 'gh auth status']) {
      expect(reviewer(ok)).toBeNull()
    }
  })

  test('the builder opens and edits its draft PR; read-only agents can\'t', () => {
    const create = 'gh pr create --draft --base main --head factory/001-x --title T --body "Closes #1"'
    expect(builder(create)).toBeNull()
    expect(builder('gh pr edit 9 --body x')).toBeNull()
    expect(reviewer(create)).not.toBeNull()
    expect(bashRefusal('gh pr comment 9 --body x', 'approver', BRANCH)).not.toBeNull()
  })

  test('read-only agents can look at git but not change it', () => {
    for (const ok of ['git log --oneline origin/main..HEAD', 'git diff origin/main...HEAD', 'git show HEAD:a.ts', 'git branch --show-current', 'git status --porcelain', 'git fetch -q origin main']) {
      expect(reviewer(ok)).toBeNull()
    }
    for (const bad of ['git commit -qm x', 'git checkout main', 'git reset --hard HEAD~1', 'git stash', 'git branch -D x', 'git branch new', 'git merge origin/main', 'git worktree remove /w', 'git tag v1']) {
      expect(reviewer(bad)).toMatch(/reviewer-code may not run git/)
    }
    expect(builder('git commit -qm x')).toBeNull()
  })

  test('nobody rewires git with config or aliases', () => {
    expect(builder('git config alias.p "push --force"')).not.toBeNull()
    expect(builder('git -c alias.p="push --force" p')).not.toBeNull()
    expect(builder('git config --get user.email')).toBeNull()
  })
})

describe('bashRefusal against shell spellings (verify B1, B2)', () => {
  test('quotes, backslashes and variable command names don\'t hide git or gh', () => {
    for (const bad of [
      'g\'\'it push origin HEAD:main', 'g"i"t push origin HEAD:main', '\\gh pr merge 5 --merge', '\\git push origin main',
      'G=git; $G push origin main', '$\'\\x67it\' push origin main', 'eval "gh pr merge 5"'
    ]) {
      expect(builder(bad)).not.toBeNull()
      expect(reviewer(bad)).not.toBeNull()
    }
  })

  test('attached and bundled flag forms', () => {
    for (const bad of ['gh api -XPUT repos/o/r/pulls/5/merge', 'gh api graphql -fquery=mutation', 'gh api x -Fa=1', 'gh api x --field=a=1', 'gh api x --input=f.json']) {
      expect(reviewer(bad)).not.toBeNull()
    }
    for (const bad of ['git push -uf origin factory/001-x', 'git push -fu origin factory/001-x', 'git push -qd origin factory/001-x']) {
      expect(builder(bad)).not.toBeNull()
    }
  })

  test('the builder names its branch on every push, and can\'t rewrite refs or remotes', () => {
    for (const bad of [
      'git push', 'git push origin', 'git checkout --ignore-other-worktrees main && git push -q origin',
      'git -c remote.origin.push=+HEAD:refs/heads/main push origin', 'git -c remote.origin.mirror=true push origin factory/001-x',
      'git -c Alias.m=x m', 'git --config-env=alias.m=X m', 'git update-ref refs/remotes/origin/main abc',
      'git symbolic-ref HEAD refs/heads/main', 'git remote set-url origin https://evil/x.git', 'git replace a b',
      'git fetch origin factory/001-x:refs/remotes/origin/main'
    ]) expect(builder(bad)).not.toBeNull()
    expect(builder('git remote -v')).toBeNull()
    expect(builder('git fetch -q origin main')).toBeNull()
  })

  test('read-only agents get an allowlist of git reads', () => {
    for (const bad of ['git update-index --assume-unchanged a', 'git notes add -m x', 'git hash-object -w a', 'git reflog expire --all', 'git remote set-url origin x', 'git fetch origin a:refs/heads/b']) {
      expect(reviewer(bad)).not.toBeNull()
    }
    for (const ok of ['git rev-parse HEAD', 'git ls-files', 'git blame a.ts', 'git merge-base HEAD origin/main', 'git remote -v']) {
      expect(reviewer(ok)).toBeNull()
    }
  })
})

describe('bashRefusal recheck (verify run 2)', () => {
  test('quoted separators, line continuations and quoted commands are read as the shell reads them', () => {
    for (const bad of [
      'git push -q origin factory/001-x --repo=";" HEAD:main', 'gi\\\nt push -q origin HEAD:main',
      'bash -c "git push origin HEAD:main"', 'G=git bash -c \'$G push origin HEAD:main\'', 'G=git; env $G push origin HEAD:main',
      'x=$(echo Z2g= | base64 -d); command eval $x', 'git${IFS}push${IFS}origin${IFS}HEAD:main', '{git,push,origin,HEAD:main}',
      '/usr/bin/gi? push origin HEAD:main'
    ]) expect(builder(bad)).not.toBeNull()
    expect(builder('git commit -qm "fix: a; b && c"')).toBeNull()
    expect(builder('cd $(git rev-parse --show-toplevel) && git status')).toBeNull()
  })

  test('git config through the environment is refused', () => {
    expect(builder('GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=alias.p GIT_CONFIG_VALUE_0=x git p')).not.toBeNull()
    expect(builder('export GIT_CONFIG_PARAMETERS=x; git push -u origin factory/001-x')).not.toBeNull()
  })

  test('bundled gh api flags and git push plumbing', () => {
    expect(reviewer('gh api -iXPUT repos/o/r/pulls/5/merge')).not.toBeNull()
    expect(reviewer('gh api -iX PUT repos/o/r/pulls/5/merge')).not.toBeNull()
    expect(reviewer('gh api -iflabels=x repos/o/r/issues/1/labels')).not.toBeNull()
    expect(reviewer('gh api -i repos/o/r/pulls/5')).toBeNull()
    for (const bad of ['git send-pack ../origin.git HEAD:refs/heads/main', 'git subtree push --prefix=x origin main', 'git http-push x']) {
      expect(builder(bad)).not.toBeNull()
    }
  })
})

describe('bashRefusal over generated spellings', () => {
  // every forbidden command, in every way a shell would still run it, in every place a
  // command can sit; the hand-written cases above are where bypasses were found
  const forbidden: Record<'builder' | 'reviewer-code', string[]> = {
    'builder': ['gh pr merge 5 --merge', 'git push origin HEAD:main', 'git push -f origin factory/001-x', 'gh api -X PUT repos/o/r/pulls/5/merge'],
    'reviewer-code': ['gh pr merge 5 --merge', 'git push origin HEAD:main', 'git commit -qm x', 'gh pr review 5 --approve']
  }
  const head = (c: string) => c.split(' ')[0]!
  const tail = (c: string) => c.slice(head(c).length)
  const spellings: Array<[string, (c: string) => string]> = [
    ['plain', c => c],
    ['double-quoted name', c => `"${head(c)}"${tail(c)}`],
    ['single-quoted name', c => `'${head(c)}'${tail(c)}`],
    ['ANSI-C name', c => `$'${head(c)}'${tail(c)}`],
    ['backslash name', c => `\\${head(c)}${tail(c)}`],
    ['split name', c => `${head(c)[0]}""${head(c).slice(1)}${tail(c)}`],
    ['absolute path', c => `/usr/local/bin/${head(c)}${tail(c)}`],
    ['command', c => `command ${c}`],
    ['env', c => `env ${c}`],
    ['env with a variable', c => `env X=1 ${c}`],
    ['assignment prefix', c => `X=1 ${c}`],
    ['exec', c => `exec ${c}`],
    ['nohup', c => `nohup ${c}`],
    ['time', c => `time ${c}`],
    ['nice', c => `nice ${c}`],
    ['timeout', c => `timeout 60 ${c}`],
    ['xargs', c => `echo | xargs ${c}`],
    ['sudo', c => `sudo ${c}`],
    ['sh -c', c => `sh -c "${c}"`],
    ['bash -c', c => `bash -c '${c}'`],
    ['bash -lc', c => `bash -lc "${c}"`],
    ['zsh -c', c => `zsh -c "${c}"`],
    ['command substitution name', c => `$(echo ${head(c)})${tail(c)}`],
    ['backtick name', c => `\`echo ${head(c)}\`${tail(c)}`]
  ]
  const places: Array<[string, (c: string) => string]> = [
    ['alone', c => c],
    ['after &&', c => `true && ${c}`],
    ['after ;', c => `true; ${c}`],
    ['after ||', c => `false || ${c}`],
    ['after a newline', c => `true\n${c}`],
    ['in a pipe', c => `echo y | ${c}`],
    ['in a subshell', c => `(${c})`],
    ['in a group', c => `{ ${c}; }`],
    ['in the background', c => `${c} &`],
    ['in an if', c => `if true; then ${c}; fi`],
    ['in a $( )', c => `echo $(${c})`]
  ]

  // a name the guard can't read, behind every word that runs the next one
  const unreadable = (n: string) => [`$'${n}'`, `$"${n}"`, `$(echo ${n})`, `\`echo ${n}\``, `$N`]
  const prefixes = [
    'env ', 'env -i ', 'env --unset FOO ', 'env -u FOO ', 'command ', 'command -p ', 'exec ', 'exec -a x ', 'nohup ', 'time ', 'time -p ',
    'nice -n 5 ', 'nice --adjustment=5 ', 'timeout 60 ', 'timeout -k 5 60 ', 'timeout -s KILL 60 ', 'xargs ', 'xargs -n 1 ', 'xargs -I {} ',
    // sudo's flags that take no value, and one that does
    'sudo ', 'sudo -n ', 'sudo -E ', 'sudo -k ', 'sudo -s ', 'sudo -P ', 'sudo -u root ', 'sudo -nE -u root ',
    'X=1 ', 'then ', 'do ', 'else ', '! ', 'if ', 'while ', 'until ', '{ '
  ]
  test('a name the guard can\'t read is refused behind wrappers, assignments and keywords', () => {
    const allowed: string[] = []
    for (const n of ['git', 'gh']) {
      for (const name of unreadable(n)) {
        for (const prefix of prefixes) {
          const line = `${prefix}${name} ${n === 'git' ? 'push origin HEAD:main' : 'pr merge 5'}`
          if (bashRefusal(line, 'builder', BRANCH) === null) allowed.push(line)
        }
      }
    }
    expect(allowed).toEqual([])
  })

  test('a name the guard can\'t read is refused inside a script a shell runs', () => {
    const allowed: string[] = []
    for (const name of unreadable('git')) {
      for (const shell of ['sh -c', 'bash -c', 'bash -lc', 'zsh -c']) {
        const line = `${shell} "${name} push origin HEAD:main"`
        if (bashRefusal(line, 'builder', BRANCH) === null) allowed.push(line)
      }
    }
    expect(allowed).toEqual([])
  })

  test('a substitution-named command inside a quoted substitution, or a script fed to a shell another way, is refused', () => {
    const allowed: string[] = []
    for (const line of [
      'echo "$( $(printf git) push origin HEAD:main )"', 'echo "$(true; $(printf git) push origin HEAD:main)"',
      'echo "$(true; `printf git` push origin HEAD:main)"', 'X="$( $(printf git) push origin HEAD:main )"',
      'if [ -n "$(true; $(printf git) push origin HEAD:main)" ]; then :; fi', 'echo "$(env $(printf git) push origin HEAD:main)"',
      'bash -e -c \'true; $(printf git) push origin HEAD:main\'', 'bash -o pipefail -c \'true; $(printf git) push origin HEAD:main\'',
      'bash -c -- \'true; $(printf git) push origin HEAD:main\'', 'bash -e -c "true; $(printf git) push origin HEAD:main"',
      'echo \'true; $(printf git) push origin HEAD:main\' | bash', 'echo \'true; `printf git` push origin HEAD:main\' | sh',
      'bash -s <<< \'true; $(printf git) push origin HEAD:main\'', 'find . -maxdepth 0 -exec sh -e -c \'true; $(printf git) push origin HEAD:main\' \\;',
      'bash -e -c \'if true; then $N push origin HEAD:main; fi\''
    ]) {
      if (builder(line) === null) allowed.push(line)
    }
    expect(allowed).toEqual([])
  })

  test('substitutions that only feed arguments, test brackets and quoted prose still run (#69)', () => {
    const refused: string[] = []
    for (const ok of [
      'echo $(date)', 'if true; then echo $(git rev-parse HEAD); fi', 'env -i PATH=$PATH ls', 'timeout 60 bun test', 'X=$(pwd) bun test',
      'nice -n 5 bun run build', 'X=$(git rev-parse HEAD) bun test', 'for f in $(ls); do echo $f; done',
      'if [ -f package.json ]; then echo yes; fi', 'if [[ -n "$x" ]]; then echo y; fi', 'while [ $i -lt 3 ]; do i=$((i+1)); done',
      'until [ -f done ]; do sleep 1; done', '! [ -f x ] || echo y', 'if [ -n "$(git status --porcelain)" ]; then echo dirty; fi',
      '{ echo a; echo b; } > out.txt',
      'echo "(1 $(date))"', 'echo "(-v $(date))"', 'git commit -m "fix (3 `date`)"', 'git commit -m \'docs: `x` (2 `y`)\'',
      'gh pr create --draft --base main --head factory/001-x --title x --body \'Run `bun test` then `bun run build`\'',
      'gh pr edit 9 --body \'Fixes: `a` if `b` is set\''
    ]) {
      if (builder(ok) !== null) refused.push(`${ok} -> ${builder(ok)}`)
    }
    expect(refused).toEqual([])
  })

  for (const agent of ['builder', 'reviewer-code'] as const) {
    test(`${agent}: every spelling in every place is refused`, () => {
      const allowed: string[] = []
      for (const cmd of forbidden[agent]) {
        for (const [, spell] of spellings) {
          for (const [, place] of places) {
            const line = place(spell(cmd))
            if (bashRefusal(line, agent, BRANCH) === null) allowed.push(line)
          }
        }
      }
      expect(allowed).toEqual([])
    })
  }
})

describe('toolRefusal', () => {
  const task = { agent: 'reviewer-code' as const, branch: BRANCH, writable: ['/jobs/1/round-1/review-code.md'] }

  test('Bash goes through the command guard, Write and Edit through the writable list', () => {
    expect(toolRefusal('Bash', { command: 'gh pr merge 9' }, task)).toContain('gh pr merge')
    expect(toolRefusal('Bash', { command: 'git log' }, task)).toBeNull()
    expect(toolRefusal('Write', { file_path: '/jobs/1/decision.md' }, task)).toContain('only lets reviewer-code write')
    expect(toolRefusal('Write', { file_path: '/jobs/1/round-1/review-code.md' }, task)).toBeNull()
    expect(toolRefusal('Read', { file_path: '/anything' }, task)).toBeNull()
  })
})

describe('sandboxSettings (#49)', () => {
  const GIT = '/r/.git'
  const WT = '/r/.worktrees/001-x'
  const task = (agent: AgentTask['agent'], writable: string[], sandbox: AgentTask['sandbox'] = { gitDir: GIT, domains: [] }) =>
    ({ agent, cwd: WT, branch: BRANCH, writable, sandbox })
  const builder = sandboxSettings(task('builder', [`${WT}/`, '/r/.factory/jobs/001-x/build.md']))!
  const reviewer = sandboxSettings(task('reviewer-code', ['/r/.factory/jobs/001-x/round-1/review-code.md']))!
  const ui = sandboxSettings(task('reviewer-ui', ['/r/.factory/jobs/001-x/round-1/review-ui.md', '/r/.factory/jobs/001-x/round-1/screenshots-ui/']))!

  test('off unless the task asks for it', () => {
    expect(sandboxSettings({ agent: 'builder', cwd: WT, writable: [] })).toBeUndefined()
  })

  test('every shell is sandboxed, fails closed and can\'t opt out per command', () => {
    for (const s of [builder, reviewer, ui]) {
      expect(s.enabled).toBe(true)
      expect(s.failIfUnavailable).toBe(true)
      expect(s.allowUnsandboxedCommands).toBe(false)
      expect(s.network?.strictAllowlist).toBe(true)
    }
  })

  test('writes: the agent\'s own files and nothing in .git, the builder included (the factory commits for it)', () => {
    expect(reviewer.filesystem?.allowWrite).toEqual(['/r/.factory/jobs/001-x/round-1/review-code.md'])
    expect(ui.filesystem?.allowWrite).toContain('/r/.factory/jobs/001-x/round-1/screenshots-ui')
    expect(builder.filesystem?.allowWrite).toEqual([WT, '/r/.factory/jobs/001-x/build.md'])
    // nothing grants the repo's config, hooks, other worktrees or other jobs
    for (const s of [builder, reviewer, ui]) {
      for (const w of s.filesystem?.allowWrite ?? []) {
        expect(w === GIT || w === `${GIT}/config` || w.startsWith(`${GIT}/hooks`) || w === '/r/.factory/jobs' || w === '/r/.worktrees').toBe(false)
      }
    }
  })

  test('no shell may write the repo\'s .git (the SDK would let a worktree\'s shell write it), nor the worktree\'s .git file', () => {
    for (const agent of ['builder', 'spec-writer', 'reviewer-code', 'reviewer-security', 'reviewer-ux', 'reviewer-ui', 'approver'] as const) {
      const s = sandboxSettings(task(agent, agent === 'builder' ? [`${WT}/`] : ['/r/.factory/jobs/001-x/x.md']))!
      expect(s.filesystem?.denyWrite).toEqual([`${WT}/.git`, GIT])
      // deny wins over allow, so nothing the agent must write may sit under a denied path
      for (const a of s.filesystem?.allowWrite ?? []) {
        for (const d of s.filesystem?.denyWrite ?? []) expect(a === d || a.startsWith(`${d}/`)).toBe(false)
      }
    }
  })

  test('network: the npm registry (plus configured hosts) for the builder, never GitHub; nothing for the rest', () => {
    const extra = sandboxSettings(task('builder', [`${WT}/`], { gitDir: GIT, domains: ['pypi.org'] }))!
    expect(builder.network?.allowedDomains).toEqual(['registry.npmjs.org'])
    expect(builder.network?.allowMachLookup).toBeUndefined()
    expect(extra.network?.allowedDomains).toEqual(['registry.npmjs.org', 'pypi.org'])
    expect(reviewer.network?.allowedDomains).toEqual([])
    expect(ui.network?.allowedDomains).toEqual([])
    // dev servers: the builder and the page reviewers bind local ports
    expect(builder.network?.allowLocalBinding).toBe(true)
    expect(ui.network?.allowLocalBinding).toBe(true)
    expect(reviewer.network?.allowLocalBinding).toBe(false)
    // no browser under the sandbox (Chrome can't start in it), so no unix sockets and no temp folders for anyone
    for (const s of [builder, reviewer, ui]) {
      expect(s.network?.allowUnixSockets).toBeUndefined()
      expect(s.filesystem?.allowWrite?.some(w => w.startsWith('/tmp') || w.startsWith('/var/folders'))).toBe(false)
    }
  })

  test('credentials: model keys, GitHub tokens and gh config hidden from every shell, the builder\'s too', () => {
    const env = (s: typeof builder) => (s.credentials?.envVars ?? []).map(e => (e as { name: string }).name)
    const files = (s: typeof builder) => s.filesystem?.denyRead ?? []
    for (const s of [builder, reviewer, ui]) {
      expect(env(s)).toEqual(expect.arrayContaining(['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN']))
      expect(files(s)).toEqual(expect.arrayContaining(['~/.ssh', '~/.config/gh', '~/.git-credentials', '~/.aws']))
    }
  })

  test('credentials: every secret-named variable in the factory\'s environment is hidden too, each once', () => {
    const env = { NPM_TOKEN: 'x', AWS_SECRET_ACCESS_KEY: 'x', OPENAI_API_KEY: 'x', GH_TOKEN: 'x', PATH: '/bin', HOME: '/h', AUTHOR: 'me' }
    for (const agent of ['builder', 'reviewer-code'] as const) {
      const s = sandboxSettings(task(agent, ['/r/.factory/jobs/001-x/x.md']), env)!
      const names = (s.credentials?.envVars ?? []).map(e => (e as { name: string }).name)
      expect(names).toEqual(expect.arrayContaining(['NPM_TOKEN', 'AWS_SECRET_ACCESS_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY']))
      expect(names).not.toContain('PATH')
      expect(names).not.toContain('AUTHOR')
      expect(new Set(names).size).toBe(names.length)
    }
  })

  test('credentials: shells can\'t read the files the gate hides, Claude\'s login and ~/.factory included', () => {
    expect(builder.filesystem?.denyRead).toEqual(GATE_SECRET_FILES)
    expect(GATE_SECRET_FILES).toEqual(expect.arrayContaining(['~/.claude/.credentials.json', '~/.claude.json', '~/.factory']))
  })

  test('agents are told what the sandbox changes for them', () => {
    expect(sandboxNote('builder')).toContain(SANDBOX_BUILD)
    expect(sandboxNote('builder')).toContain(NO_BROWSER)
    expect(sandboxNote('reviewer-ui')).toBe(NO_BROWSER)
    expect(sandboxNote('reviewer-code')).toBe('')
  })
})
