# @bangbang93/opencode-edit-error-recovery

An [OpenCode](https://opencode.ai) plugin that stops the model from retrying a failed `edit` against its own idea of the file.

When `edit` fails because the text is not in the file, matches more than once or would change nothing, a reminder is
appended to the error. It tells the model to read the file, find where its assumption was wrong, tell the user about
the failed edit, and only then edit again.

## Install

Add the package to `plugins` in `opencode.jsonc`:

```jsonc
{
  "plugins": ["@bangbang93/opencode-edit-error-recovery@0.1.0"]
}
```

To run a checkout of the repository instead, point the entry at `packages/edit-error-recovery`.

## Behavior

- Only failed `edit` calls are touched. The error keeps its text, and the reminder follows it after a blank line under
  the heading `[edit-error-recovery]`.
- The reminder is added when `oldString` is not found, when it matches more than once without `replaceAll`, and when
  the edit would change nothing.
- Every other failure keeps its message, for example a missing file or a denied permission.

## Disable

Add `"-edit-error-recovery"` to the `plugins` array.

## License

MIT. [NOTICE.md](./NOTICE.md) lists what this plugin derives from.
