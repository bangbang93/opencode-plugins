# Notice

This plugin re-implements the edit-error-recovery hook of
[oh-my-openagent](https://github.com/code-yeongyu/oh-my-openagent) 5.1.24 for the OpenCode V2 plugin API.

## Sources

- Hook design: `packages/omo-opencode/src/hooks/edit-error-recovery/hook.ts` of oh-my-openagent 5.1.24, commit
  `fda8eb83630682c22a18e06b51b7366f843858b9` (Sustainable Use License v1.0). No source text from that package is
  included here.

## Differences from the oh-my-openagent hook

- Built on `ctx.tool.hook("execute.after")`. OpenCode 2.4 reports a failed `edit` as an error instead of as the tool's
  output, so the reminder is appended to the error's message.
- Failures are recognized by fragments of the OpenCode 2.4 messages: `oldString` not found, several matches without
  `replaceAll`, and every `No changes to apply` error. The last group is wider than the original's check for identical
  strings, because OpenCode 2.4 also reports an edit that would leave the file unchanged this way.
- The reminder is reworded.

## Dependencies

- `@opencode/plugin` must stay compatible with the OpenCode release that loads the plugin.

## Disable

Add `"-edit-error-recovery"` to the `plugins` array in `opencode.jsonc`.
