# @bangbang93/opencode-comment-checker

An [OpenCode](https://opencode.ai) plugin that makes the model justify or remove every comment it adds.

After a successful `edit` or `write`, the changed text is sent to the
[comment-checker](https://github.com/code-yeongyu/go-claude-code-comment-checker) binary (Rust + tree-sitter, 30+ languages).
When it finds a new comment, a warning is appended to the tool result, and the model has to explain the comment or delete it.

## Install

Add the package to `plugins` in `opencode.jsonc`:

```jsonc
{
  "plugins": ["@bangbang93/opencode-comment-checker@0.1.0"]
}
```

To run a checkout of the repository instead, point the entry at `packages/comment-checker`.

## Behavior

- `edit` and `write` are checked. `patch` and other tools are not.
- A session gets at most one warning every 30 seconds, and the window opens only once a warning was delivered.
- Comments that were already in the replaced text, and comments the checker allows (linter directives, BDD steps, shebangs), do not count.
- If the checker binary is missing or fails to start, the plugin logs `[comment-checker] disabled: …` once and does nothing else.

## Disable

Add `"-comment-checker"` to the `plugins` array.

## License

MIT. [NOTICE.md](./NOTICE.md) lists what this plugin derives from.
