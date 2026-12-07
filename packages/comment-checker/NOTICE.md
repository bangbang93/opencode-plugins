# Notice

This plugin re-implements the comment-checker hook of
[oh-my-openagent](https://github.com/code-yeongyu/oh-my-openagent) 5.1.24 for the OpenCode V2 plugin API.

## Sources

- Hook design: `packages/omo-opencode/src/hooks/comment-checker/` and `packages/comment-checker-core/` of
  oh-my-openagent 5.1.24, commit `fda8eb83630682c22a18e06b51b7366f843858b9` (Sustainable Use License v1.0).
  No source text from that package is included here.
- Checker binary: [code-yeongyu/go-claude-code-comment-checker](https://github.com/code-yeongyu/go-claude-code-comment-checker)
  v0.8.2 (MIT), installed as the npm package `@code-yeongyu/comment-checker`.

## Differences from the oh-my-openagent hook

- Built on `ctx.tool.hook("execute.after")` and covers the `edit` and `write` tools. The `patch` tool is not covered.
- A `write` that replaces an existing file is sent as an edit whose old text is the file's content before the write, read in `execute.before`.
- The checker's list is filtered by the plugin: a BDD or AAA keyword that introduces a step description is allowed where the checker allows only the bare keyword, and `allow` and `skipPaths` options add more. The allowed comments are removed from the list in the warning, which is dropped once the list is empty.
- `prompt` is passed to the checker as `--prompt`, as `comment_checker.custom_prompt` is in oh-my-openagent.
- The regex pre-filter is dropped because the checker takes about 2 ms per run.
- The per-session gap is recorded only when a warning is delivered, and concurrent checks no longer cancel each other.
- The warning is appended to `result.content`.

## Dependencies

- The plugin talks to the checker over its stdin JSON contract and parses the `<comment>` elements of its warning, so `@code-yeongyu/comment-checker` is pinned to an exact
  version. Its `postinstall` is only a fallback download from GitHub Releases. This workspace denies it in
  `pnpm-workspace.yaml`, so the binary comes from the integrity-checked npm platform package unless the `binary`
  option names another checker.
- `@opencode/plugin` must stay compatible with the OpenCode release that loads the plugin.

## Disable

Add `"-comment-checker"` to the `plugins` array in `opencode.jsonc`.
