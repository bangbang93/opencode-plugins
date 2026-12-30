# Changelog

All notable changes to the packages under `packages/` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the versions follow [SemVer](https://semver.org/).
Each release is tagged `<package directory>-v<version>`, and the date is the day the version reached npm.

Every package also carries a `0.0.0-stage` version on npm: a placeholder that staged publishing set up a minute
before `0.1.0`. It is not a release and has no tag.

## Unreleased

Nothing.

## @bangbang93/opencode-comment-checker

### 0.4.0 — 2026-12-30

[Changes](https://github.com/bangbang93/opencode-plugins/compare/comment-checker-v0.3.0...comment-checker-v0.4.0)

#### Added

- `patch` is checked: the lines a hunk adds to each file are the new text and the lines it removes the old one, so a
  comment the hunk leaves in place is not reported. `*** Move to:` checks the destination, and one patch is reported
  as a single warning with one list per file.

### 0.3.0 — 2026-12-07

[Changes](https://github.com/bangbang93/opencode-plugins/compare/comment-checker-v0.2.0...comment-checker-v0.3.0)

#### Added

- `binary` option: the checker to run instead of the one that comes with `@code-yeongyu/comment-checker`, as a path or
  the name of a command on `PATH`. The published checker does not check `.kts` files; a build with the upstream fix
  can be used before its release. One that cannot be started disables the plugin like a missing packaged checker.

### 0.2.0 — 2026-12-01

[Changes](https://github.com/bangbang93/opencode-plugins/compare/comment-checker-v0.1.0...comment-checker-v0.2.0)

#### Added

- Options, read from the `options` object of the plugin entry in `opencode.jsonc`:
  - `allow`: regular expressions matched case-insensitively against a comment without its markers. A match is not
    reported.
  - `skipPaths`: globs of files that are not checked, relative to the project directory. `*` and `?` stay within one
    path segment, `**` spans segments, and `**/` also matches no directory.
  - `prompt`: the warning text in place of the checker's built-in one. `{{comments}}` expands to the comments that are
    still reported; a prompt without it prints no list, so `allow` cannot apply to it.
- A BDD or AAA keyword that introduces a step description, such as `// Arrange: a logged-in user` or
  `# then: the row exists`, is not reported. The checker itself allows only the bare keyword.
- A `write` that replaces an existing file is checked against the file's previous content, read in `execute.before`,
  so the comments it keeps are not reported as new. A new file is checked as a whole.

#### Changed

- Allowed comments are removed from the list in the warning, and no warning is appended once the list is empty.
- An option of the wrong type fails the plugin's setup with the option's name in the message.

#### Fixed

- The README claimed that BDD steps are never reported. Only a bare keyword was.

### 0.1.0 — 2026-11-27

#### Added

- Initial release, a re-implementation of the comment-checker hook of
  [oh-my-openagent](https://github.com/code-yeongyu/oh-my-openagent) 5.1.24 for the OpenCode V2 plugin API.
- After a successful `edit` or `write`, the changed text is sent to the
  [comment-checker](https://github.com/code-yeongyu/go-claude-code-comment-checker) binary (Rust + tree-sitter,
  30+ languages). When it finds a new comment, its warning is appended to the tool result. `patch` is not covered.
- Comments that were already in the replaced text, linter directives, bare BDD keywords and shebangs do not count.
- A session gets at most one warning every 30 seconds, counted from the delivered warning. Sessions are independent.
- If the checker binary cannot be resolved, spawned or run, the plugin logs `[comment-checker] disabled: …` once and
  does nothing else. The hook never throws.

## @bangbang93/opencode-edit-error-recovery

### 0.1.0 — 2026-11-28

#### Added

- Initial release. After a failed `edit`, a reminder to read the file before trying again is appended to the error
  message after the original text and a blank line, under the heading `[edit-error-recovery]`.
- A failure counts when its message contains one of three fragments of the `edit` tool's wording: `No changes to
  apply:`, `Could not find oldString in` or `matches for oldString, but expected exactly one`. The fragments are not
  anchored, because an earlier hook may put text in front of the message.
- Only `error` events of `edit` are touched. The hook never throws and leaves every other event untouched.

## @bangbang93/opencode-bash-file-read-guard

### 0.1.0 — 2026-11-28

#### Added

- Initial release. The `execute.before` hook fails a `shell` or `bash` call whose command is exactly `cat FILE`,
  `head [-n N] FILE` or `tail [-n N] FILE`: one file, no option, pipe or second command. The failure carries the
  advice to use the `read` tool instead.
- Every other event resolves, and `input` is never modified.

## @bangbang93/opencode-write-existing-file-guard

### 0.1.0 — 2026-11-28

#### Added

- Initial release. Paths are resolved against the project directory and tracked by their real path; only files inside
  it are guarded.
- A completed `read` grants its session one `write` of that file. A failed read, a `write`, an `edit` and a `patch`
  grant nothing.
- A `write` to an existing file without a grant fails with `File already exists: <path>. Read it with the read tool
  before you overwrite it.` A file that does not exist yet is never blocked.
- A granted write removes the file from every other session's grants.
- At most 256 sessions and 1024 files per session are kept, least recently used first. Sessions are independent, and a
  subagent has its own session.

## @bangbang93/opencode-aio

### 0.4.0 — 2026-12-30

[Changes](https://github.com/bangbang93/opencode-plugins/compare/opencode-aio-v0.3.0...opencode-aio-v0.4.0)

#### Changed

- Depends on `@bangbang93/opencode-comment-checker` 0.4.0, so the bundled copy checks `patch`.

### 0.3.0 — 2026-12-07

[Changes](https://github.com/bangbang93/opencode-plugins/compare/opencode-aio-v0.2.0...opencode-aio-v0.3.0)

#### Changed

- Depends on `@bangbang93/opencode-comment-checker` 0.3.0, so `binary` can be set under `"comment-checker"` in the
  bundle's options.

### 0.2.0 — 2026-12-01

[Changes](https://github.com/bangbang93/opencode-plugins/compare/opencode-aio-v0.1.0...opencode-aio-v0.2.0)

#### Added

- Each bundled plugin receives the bundle's `options[<its id>]`, so it is configured as it would be when listed on its
  own, for example `{ "options": { "comment-checker": { "allow": ["^准备"] } } }`.

#### Changed

- Depends on `@bangbang93/opencode-comment-checker` 0.2.0.
- The README explains that OpenCode runs one plugin per id, the copy it loaded first, so a project cannot hand options
  to the bundle while the global configuration already lists it.

### 0.1.0 — 2026-11-28

#### Added

- Initial release. One plugin with the id `opencode-aio` whose `setup` calls the `setup` of every bundled plugin in
  order, with the context it would get on its own: `opencode-comment-checker`, `opencode-edit-error-recovery`,
  `opencode-bash-file-read-guard` and `opencode-write-existing-file-guard`, each at its exact 0.1.0.
- Add `"-opencode-aio"` to `plugins` to turn them all off. A bundled plugin that is listed next to the bundle runs
  twice.
