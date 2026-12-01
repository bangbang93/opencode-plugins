import { Plugin } from "@opencode/plugin"
import bashFileReadGuard from "@bangbang93/opencode-bash-file-read-guard"
import commentChecker from "@bangbang93/opencode-comment-checker"
import editErrorRecovery from "@bangbang93/opencode-edit-error-recovery"
import writeExistingFileGuard from "@bangbang93/opencode-write-existing-file-guard"

const PLUGINS = [commentChecker, editErrorRecovery, bashFileReadGuard, writeExistingFileGuard]

export default Plugin.define({
  id: "opencode-aio",
  async setup(ctx) {
    // Each bundled plugin gets the options under its own id, as it would when listed on its own.
    for (const plugin of PLUGINS) {
      await plugin.setup(Object.create(ctx, { options: { value: ctx.options[plugin.id] ?? {} } }))
    }
  },
})
