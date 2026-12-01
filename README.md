# opencode-plugins

[OpenCode](https://opencode.ai) v2 plugins, maintained as a pnpm workspace. Each directory under `packages/` is one
plugin and one npm package. Releases are listed in [CHANGELOG.md](CHANGELOG.md).

| Package | What it does |
| --- | --- |
| [`@bangbang93/opencode-comment-checker`](packages/comment-checker/README.md) | Makes the model justify or remove the comments it adds with `edit` and `write`. |
| [`@bangbang93/opencode-edit-error-recovery`](packages/edit-error-recovery/README.md) | Appends a reminder to a failed `edit` that tells the model to read the file before it tries again. |
| [`@bangbang93/opencode-bash-file-read-guard`](packages/bash-file-read-guard/README.md) | Blocks `cat`, `head` and `tail` so the model reads files with the `read` tool. |
| [`@bangbang93/opencode-write-existing-file-guard`](packages/write-existing-file-guard/README.md) | Blocks `write` to an existing file that the session has not read. |
| [`@bangbang93/opencode-aio`](packages/opencode-aio/README.md) | Loads every plugin above with one entry. |

## Develop

Node 22.18 or newer, Bun, and pnpm 12 (the exact version is pinned in `package.json`).

```bash
pnpm install
pnpm test        # every package, under Node
pnpm test:bun    # every package, under Bun, the runtime OpenCode loads plugins with
pnpm typecheck
```

Inside a package directory, `pnpm test`, `pnpm test:bun` and `pnpm typecheck` cover that package alone.

## Load a checkout in OpenCode

Point an entry of the `plugins` array in `opencode.jsonc` at a package directory. OpenCode loads the TypeScript source
directly; there is nothing to build.

```jsonc
{
  "plugins": ["../opencode-plugins/packages/comment-checker"]
}
```

The entry is a directory path, absolute or relative to the `opencode.jsonc` that holds it. Do not prefix it with `~`:
OpenCode loads such an entry, but its update check then treats it as an npm package, warns on every start and leaves a
directory named `~` in `~/.cache/opencode/npm/`.

To install a published version instead, see the package's README.

## Add a plugin

1. Create `packages/<name>/` with a `package.json` that declares `name`, `version`, `exports` and `files`.
2. Add `index.ts` with a default export of `Plugin.define({ id, setup })`, and a `tsconfig.json` that extends
   `../../tsconfig.base.json`.
3. Declare the plugin's runtime dependencies in that package, add tests and a README, and list the package above.
4. Add the package to `PLUGINS` and `dependencies` in `packages/opencode-aio`, so that the bundle ships it.

[AGENTS.md](AGENTS.md) covers the conventions that apply to every change.

## License

[MIT](LICENSE)
