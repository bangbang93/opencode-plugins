# Notice

This plugin re-implements the write-existing-file-guard hook of
[oh-my-openagent](https://github.com/code-yeongyu/oh-my-openagent) 5.1.24 for the OpenCode V2 plugin API.

## Sources

- Hook design: `packages/omo-opencode/src/hooks/write-existing-file-guard/` of oh-my-openagent 5.1.24, commit
  `fda8eb83630682c22a18e06b51b7366f843858b9` (Sustainable Use License v1.0). No source text from that package is
  included here.

## Differences from the oh-my-openagent hook

- A read is registered in `ctx.tool.hook("execute.after")` once it completed. The original registered it before the
  read ran, so a read that was denied or failed also allowed the overwrite.
- There is no `overwrite` argument and no exemption for `.omo/**`. OpenCode 2.4's `write` tool has no such argument,
  and `.omo` is the workspace of oh-my-openagent's own planning tools.
- The error names the file and says to read it first.
- Records are dropped when the caps are reached. The plugin does not listen for `session.deleted`.

## Dependencies

- `@opencode/plugin` must stay compatible with the OpenCode release that loads the plugin.

## Disable

Add `"-write-existing-file-guard"` to the `plugins` array in `opencode.jsonc`.
