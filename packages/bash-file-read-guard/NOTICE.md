# Notice

This plugin re-implements the bash-file-read-guard hook of
[oh-my-openagent](https://github.com/code-yeongyu/oh-my-openagent) 5.1.24 for the OpenCode V2 plugin API.

## Sources

- Hook design: `packages/omo-opencode/src/hooks/bash-file-read-guard.ts` of oh-my-openagent 5.1.24, commit
  `fda8eb83630682c22a18e06b51b7366f843858b9` (Sustainable Use License v1.0). No source text from that package is
  included here.

## Differences from the oh-my-openagent hook

- Built on `ctx.tool.hook("execute.before")`. The hook throws, so OpenCode fails the call with the warning as its
  error and the command does not run.
- OpenCode 2.4 registers the bash tool as `shell`, so that name is checked as well.
- The warning is reworded: OpenCode's `read` tool has no hash anchors.

## Dependencies

- `@opencode/plugin` must stay compatible with the OpenCode release that loads the plugin.

## Disable

Add `"-bash-file-read-guard"` to the `plugins` array in `opencode.jsonc`.
