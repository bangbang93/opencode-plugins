# AGENTS.md

Guidelines for coding agents working in this repository.

## What this is

Plugins for OpenCode v2, one npm package per directory under `packages/`. A plugin's `index.ts` default-exports
`Plugin.define({ id, setup })`. Nothing is compiled: OpenCode loads the TypeScript source directly, and published
packages ship it, as the [OpenCode plugin docs](https://opencode.ai/docs/build/plugins) describe.

## Layout

- `packages/<name>/index.ts`: the plugin.
- `packages/<name>/index.test.ts`: its tests, run against the real dependencies.
- `packages/<name>/README.md` and `NOTICE.md`: usage and provenance. Both ship with the package.
- `packages/<name>/package.json`: its `repository` is this repository with `directory` set to the package's directory.
- `tsconfig.base.json`: compiler options every package extends.
- `pnpm-workspace.yaml`: the workspace globs and the install-script policy.

## Commands

Use pnpm only. `packageManager` pins the version and `pnpm-lock.yaml` is tracked.

```bash
pnpm install
pnpm test        # every package under Node
pnpm test:bun    # every package under Bun
pnpm typecheck
```

Inside a package directory, the same scripts (`test`, `test:bun`, `typecheck`) cover that package alone.

Run the tests under both runtimes before committing. OpenCode loads plugins with its embedded Bun, while `node --test`
is the default, and they differ: Node strips types only outside `node_modules` and needs the `.ts` extension in import
specifiers. Node 22.18 or newer is required for `pnpm test`.

## Dependencies

- A plugin's runtime dependencies belong in its own `package.json`, never at the workspace root.
- `@opencode/plugin` keeps a caret range. Its major and minor track the OpenCode release it targets, so bump it
  together with the OpenCode version in use.
- Pin a dependency exactly when the plugin depends on a binary or a wire contract it ships.
  `@code-yeongyu/comment-checker` is one: the plugin feeds its stdin a JSON document.
- pnpm 12 runs no install script of a dependency until `allowBuilds` in `pnpm-workspace.yaml` allows or denies it, and
  the install fails with `ERR_PNPM_IGNORED_BUILDS` until then. Decide for each package whether its scripts are needed,
  and record the decision there instead of approving a batch.
- pnpm 12 installs no version published within the last 24 hours. A range or a tag resolves to the newest older one
  without a warning, so check which version a fresh release resolved to. An exact version is installed, and pnpm then
  adds it to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml` on its own. That entry is a supply-chain decision for
  the maintainer: remove it and wait a day unless told otherwise. Read the file before every commit.

## comment-checker

Behavior the tests and users rely on:

- Only `completed` events of the `edit`, `write` and `patch` tools are checked. A file matching a `skipPaths`
  glob is not checked either.
- The hook never throws. If the checker binary cannot be resolved, spawned or run, the plugin logs
  `[comment-checker] disabled: …` once and returns from every later event. An option of the wrong type is the one
  thing that fails, at setup, with the option's name in the message.
- `binary` names the checker to run instead of the one from `@code-yeongyu/comment-checker`: a path, or a command
  on `PATH`. One that cannot be started disables the plugin as a missing packaged checker does.
- The checker picks its input field by `tool_name`: `Edit` reads `old_string` and `new_string`, `Write` reads
  `content`. A `write` that replaces an existing file is sent as `Edit`, with the file's content from
  `execute.before` as `old_string`, so the comments it keeps are not reported. A file that cannot be read in
  `execute.before`, including one that does not exist yet, is sent as `Write`.
- A `patch` is one check per file its hunks add lines to, read from `patchText`: for `*** Update File:` the `-`
  lines are the old text and the `+` lines the new text, context lines count for neither because the checker
  compares comments by text, and `*** Move to:` names the file. `*** Add File:` is new text only and is sent as
  `Write`, and a file with no added line is not checked. Inside an update hunk only an unindented `***` header ends
  the hunk.
- A session gets one warning per 30 seconds, counted from the delivered warning. Sessions are independent.
- The warning is the checker's stderr when it exits with code 2, with the allowed comments removed from its
  `<comments>` element. A call that checks several files is reported as one warning: the checker's text once, then
  one `<comments>` element per file. Nothing is appended once every element would be empty. A comment is allowed
  when its text without markers matches `^(given|when|then|arrange|act|assert)\b` or a pattern of `allow`, both
  case-insensitively.
- The warning is appended to `result.content`: joined to a string after two newlines, added as a `{ type: "text" }`
  part to an array, or used as the content when there is none.
- `prompt` is passed as `--prompt`, and `undefined` keeps the checker's built-in text. `{{comments}}` expands to the
  `<comments>` element. A prompt without it prints no element, so nothing can be removed and the warning goes out as
  the checker wrote it.
- The `<comment>` elements are parsed from the checker's stderr with `COMMENTS_BLOCK` and `COMMENT_ELEMENT`; the
  checker does not escape the comment text, so a comment containing `</comment>` ends its element early.

## edit-error-recovery

Behavior the tests and users rely on:

- Only `error` events of the `edit` tool are touched. The reminder is appended to `event.error.message` after the
  original text and a blank line, under the heading `[edit-error-recovery]`.
- A failure counts when its message contains one of three fragments of the `edit` tool's wording: `No changes to
  apply:`, `Could not find oldString in` or `matches for oldString, but expected exactly one`. The fragments are not
  anchored, because an earlier hook may put text in front of the message. Update them when OpenCode changes its
  wording.
- The hook never throws and leaves every other event untouched.

## bash-file-read-guard

Behavior the tests and users rely on:

- The `execute.before` hook throws for `shell` and `bash` calls whose `command` is `cat FILE`, `head [-n N] FILE` or
  `tail [-n N] FILE` and nothing else: one file, no option, pipe or second command. OpenCode then fails the call with
  the warning as its error. OpenCode 2.4 registers the tool as `shell`; `bash` is accepted as well.
- Every other event resolves, and `input` is never modified.

## write-existing-file-guard

Behavior the tests and users rely on:

- Paths are resolved against `ctx.location.directory`, the directory of the project or worktree that the plugin
  instance serves, and tracked by their real path. Only files inside that directory are guarded.
- A completed `read` in `execute.after` grants its session one `write` of that file. A failed read, a `write`, `edit`
  and `patch` grant nothing, and the `execute.before` hook inspects only `write`.
- `write` to an existing file without a grant fails with `File already exists: <path>. Read it with the read tool
  before you overwrite it.` A file that does not exist yet is never blocked.
- A granted write removes the file from every other session's grants.
- At most 256 sessions and 1024 files per session are kept, least recently used first. Map insertion order is the
  recency record: `touch` re-inserts a session whenever it is used.
- Sessions are independent, and a subagent has its own session.

## opencode-aio

Behavior the tests and users rely on:

- The bundle is one plugin with the id `opencode-aio`. Its `setup` calls the `setup` of every plugin in `PLUGINS`, in
  order, with the same context except `options`, which is the bundle's `options[<plugin id>]`, so that a bundled
  plugin is configured as it would be on its own. `"-opencode-aio"` turns them all off, and a bundled plugin that is
  listed next to the bundle runs twice.
- The bundled plugins are `workspace:*` dependencies: they link to the local packages and are published as exact
  versions. A new plugin under `packages/` is added to `PLUGINS` and to `dependencies`.
- None of the bundled plugins returns a cleanup from `setup`, so the bundle returns none either. A plugin that starts
  returning one needs the bundle to run it.

## Verifying that OpenCode loads a plugin

The tests call the hook directly and never start OpenCode. To check the real loading path, reference the package
directory under `plugins` in an `opencode.jsonc` of a scratch project and run OpenCode there:

```bash
opencode run --standalone --auto --archived --format json --model <provider/model> \
  "use the edit tool to add the comment // TODO: refactor this later to sample.ts, then stop"
```

`--standalone` starts a private server and leaves the running one alone. In the JSON output, the `edit` tool part's
`state.metadata.content` must end with the warning.

Reference the directory by an absolute or a relative path. A `~/` prefix loads as well, but it makes OpenCode's update
check treat the entry as an npm package, which warns on every start. `opencode plugin list` exits before local plugins
finish loading; the `loading plugin id=… entrypoint=…` lines in the logs are the reliable record of what was loaded.

The private server still loads every plugin from the user's global configuration, including an older copy of the same
plugin. OpenCode runs one plugin per id, the copy it loaded first, so a scratch copy that shares an id with a globally
listed plugin never runs and a later entry with that id re-enables the global copy. Either point
`OPENCODE_CONFIG_DIR` at a scratch directory that holds only the plugins under test, or test a copy with a distinct
`id` and a marker in its appended text.

## Publishing

1. `pnpm --filter <package> pack`, then read the tarball listing. Only `files`, `README.md`, `package.json` and the
   workspace `LICENSE` ship.
2. Install the tarball into a scratch directory and load it from there by its path (`./node_modules/<name>`); a bare
   package name makes OpenCode fetch the published package instead. OpenCode runs Bun, which strips types inside
   `node_modules`; Node does not.
3. Publish only when the maintainer asks. `publishConfig.access` is `public` because the scope defaults to restricted.
   npm asks for a one-time password, passed with `--otp`. The packument and the tarball take a few minutes to appear
   after the publish; `/-/package/<name>/dist-tags` on the registry answers before the cached packument does.
4. Record the release in `CHANGELOG.md` under its package, with the day it reached npm.

The version bump is its own commit, and the README install snippets move to the new version with it. Each release is
tagged `<name>-v<version>` at that commit, so the tagged tree holds the published content.

## Commits

- Conventional Commits with a Chinese subject and no trailing period, such as `feat: 新增comment-checker插件`. One
  concern per commit; name the issue when the commit is about one.
- Commits are SSH-signed through the maintainer's global Git configuration. Do not bypass signing, change Git
  configuration, or push unless asked.
- Every commit must leave the workspace usable: `pnpm install --frozen-lockfile` and the tests pass at each one.

## Writing

- Code, comments, logs and docs are in English; commit subjects are in Chinese.
- State final behavior and the reasons behind it. Leave out the conversation that led there: no step-by-step change
  logs, no "as requested".
- A README is for people: what the package is, how to install and use it, what it does not do. Keep implementation
  notes in the code or here.
- Comment only what the code cannot show, in one line when one line is enough.
- Guard only against risks that can be reached: external input, stored data, concurrency, third-party systems. Do not
  add fallbacks for values a contract already guarantees, handlers for exceptions that cannot be thrown, or parameters
  and abstractions held "for later". When unsure whether a guard carries weight, delete it and run the tests.
