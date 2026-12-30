# @bangbang93/opencode-comment-checker

An [OpenCode](https://opencode.ai) plugin that makes the model justify or remove every comment it adds.

After a successful `edit`, `write` or `patch`, the changed text is sent to the
[comment-checker](https://github.com/code-yeongyu/go-claude-code-comment-checker) binary (Rust + tree-sitter, 30+ languages).
When it finds a new comment, a warning is appended to the tool result, and the model has to explain the comment or delete it.

## Install

Add the package to `plugins` in `opencode.jsonc`:

```jsonc
{
  "plugins": ["@bangbang93/opencode-comment-checker@0.3.0"]
}
```

To run a checkout of the repository instead, point the entry at `packages/comment-checker`.

## Behavior

- `edit`, `write` and `patch` are checked. Other tools are not.
- A `write` that replaces an existing file is checked against the file's previous content, so the comments it keeps are not reported. A new file is checked as a whole.
- A `patch` is checked file by file from its own text: the lines a hunk adds are the new text and the lines it removes the old one, so a comment the hunk leaves in place is not reported. `*** Move to:` checks the destination, and what one patch adds is reported in a single warning, one list per file.
- A session gets at most one warning every 30 seconds, and the window opens only once a warning was delivered.
- The checker itself skips linter directives, shebangs and a bare BDD keyword such as `// given`. This plugin also skips a BDD or AAA keyword that introduces a step description, such as `// Arrange: a logged-in user` or `# then: the row exists`, and whatever `allow` matches.
- An allowed comment is removed from the list in the warning, and no warning is appended once the list is empty.
- If the checker binary is missing or fails to start, the plugin logs `[comment-checker] disabled: …` once and does nothing else.

## Configure

Options come from the `options` object of the plugin entry in `opencode.jsonc`, so a project can set its own in the config file at its root or under `.opencode/`. Through the
[`opencode-aio`](../opencode-aio/README.md) bundle the options go under `"comment-checker"`; see that README for where the bundle can be configured.

```jsonc
{
  "plugins": [
    {
      "package": "@bangbang93/opencode-comment-checker@0.3.0",
      "options": {
        "allow": ["^准备", "^执行", "^断言"],
        "skipPaths": ["**/*Test.kt", "src/test/**"],
        "prompt": "Comments were added:\n{{comments}}\nJustify each one or remove it."
      }
    }
  ]
}
```

| Option | What it does |
| --- | --- |
| `allow` | Regular expressions, matched case-insensitively against a comment without its markers (`//`, `#`, `--`, `/* */`). A match is not reported. |
| `skipPaths` | Globs of files that are not checked, relative to the project directory. `*` and `?` stay within one path segment, `**` spans segments, and `**/` also matches no directory. |
| `prompt` | The warning text, sent to the checker in place of its built-in one. `{{comments}}` expands to the list of comments that are still reported. A prompt without `{{comments}}` prints no list, so `allow` cannot apply to it. |
| `binary` | The checker to run instead of the one that comes with `@code-yeongyu/comment-checker`: a path, or the name of a command on `PATH`. Use it to run a build that has a fix the published release lacks. One that cannot be started disables the plugin like a missing packaged checker. |

An option of the wrong type fails the plugin's setup with the option's name.

## Disable

Add `"-comment-checker"` to the `plugins` array.

## License

MIT. [NOTICE.md](./NOTICE.md) lists what this plugin derives from.
