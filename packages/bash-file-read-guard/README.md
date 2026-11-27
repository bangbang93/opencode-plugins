# @bangbang93/opencode-bash-file-read-guard

An [OpenCode](https://opencode.ai) plugin that keeps the model from reading files with `cat`, `head` and `tail`.

OpenCode's `read` tool is the better way to read a file: it numbers each line, reads large files in sections, and
opens images and PDFs. When the model runs a plain `cat FILE`, `head [-n N] FILE` or `tail [-n N] FILE`, the plugin
blocks the command and returns that advice as the tool's error, so the model switches to `read`.

## Install

Add the package to `plugins` in `opencode.jsonc`:

```jsonc
{
  "plugins": ["@bangbang93/opencode-bash-file-read-guard@0.1.0"]
}
```

To run a checkout of the repository instead, point the entry at `packages/bash-file-read-guard`.

## Behavior

- Only the shell tool is watched, and only a command that is `cat`, `head` or `tail` and one file, nothing else.
- Anything else runs as usual: another option, several files, a pipe, or a second command in the same line.
- The command does not run when it is blocked.

## Disable

Add `"-bash-file-read-guard"` to the `plugins` array.

## License

MIT. [NOTICE.md](./NOTICE.md) lists what this plugin derives from.
