import assert from "node:assert/strict"
import test from "node:test"
import { Plugin } from "@opencode/plugin"
import plugin from "./index.ts"

type Content = string | ReadonlyArray<{ type: "text"; text: string }>
type AfterEvent = { tool: string; sessionID: string; status: "completed"; input: unknown; result: { content?: Content } }
  | { tool: string; sessionID: string; status: "error"; input: unknown; error: { message: string } }

const NOT_FOUND =
  "Could not find oldString in src/app.ts. It must match exactly, including whitespace and indentation."
const MULTIPLE =
  "Found 3 matches for oldString, but expected exactly one. Add more surrounding context to make oldString unique, or set replaceAll to true to replace every occurrence."
const IDENTICAL = "No changes to apply: oldString and newString are identical."
const UNCHANGED =
  "No changes to apply: the edit leaves src/app.ts unchanged. Line endings follow the file; to change them, write \\r explicitly in oldString or newString."
const LAST_LINE = "Do not call edit again until you have read the file."
const HEADER = "[edit-error-recovery]"

async function loadHook(): Promise<(event: AfterEvent) => Promise<void>> {
  let hook: ((event: AfterEvent) => Promise<void>) | undefined
  const ctx = {
    tool: {
      async hook(name: string, callback: (event: AfterEvent) => Promise<void>) {
        if (name === "execute.after") hook = callback
        return { dispose: async () => {} }
      },
    },
  } as unknown as Plugin.Context
  await plugin.setup(ctx)
  if (hook === undefined) throw new Error('the plugin did not register "execute.after"')
  return hook
}

function failed(tool: string, message: string): AfterEvent {
  return { tool, sessionID: "session", status: "error", input: { path: "src/app.ts" }, error: { message } }
}

function occurrences(text: string, part: string): number {
  return text.split(part).length - 1
}

async function assertReminderFollows(hook: (event: AfterEvent) => Promise<void>, message: string): Promise<void> {
  const event = failed("edit", message)
  await hook(event)
  assert.equal(event.status, "error")
  if (event.status !== "error") return
  assert.ok(event.error.message.startsWith(`${message}\n\n${HEADER}\n`), event.error.message)
  assert.ok(event.error.message.endsWith(LAST_LINE), event.error.message)
  assert.equal(occurrences(event.error.message, HEADER), 1)
}

async function assertUntouched(hook: (event: AfterEvent) => Promise<void>, event: AfterEvent): Promise<void> {
  const snapshot = structuredClone(event)
  await hook(event)
  assert.deepEqual(event, snapshot)
}

test("oldString that is not in the file: the reminder follows the error", async () => {
  await assertReminderFollows(await loadHook(), NOT_FOUND)
})

test("oldString that matches more than once without replaceAll: the reminder follows the error", async () => {
  await assertReminderFollows(await loadHook(), MULTIPLE)
})

test("oldString and newString that are identical: the reminder follows the error", async () => {
  await assertReminderFollows(await loadHook(), IDENTICAL)
})

test("an edit that would leave the file unchanged: the reminder follows the error", async () => {
  await assertReminderFollows(await loadHook(), UNCHANGED)
})

test("the failure is recognized behind text another hook put in front of it", async () => {
  await assertReminderFollows(await loadHook(), `<tool-repair>\nThere is no "eedit" tool, so this ran as "edit".\n</tool-repair>\n\n${NOT_FOUND}`)
})

test("an edit error about something else is left untouched", async () => {
  const hook = await loadHook()
  await assertUntouched(hook, failed("edit", "File not found: src/app.ts"))
})

test("a failed write is left untouched", async () => {
  const hook = await loadHook()
  await assertUntouched(hook, failed("write", NOT_FOUND))
})

test("a completed edit is left untouched", async () => {
  const hook = await loadHook()
  const event: AfterEvent = {
    tool: "edit",
    sessionID: "session",
    status: "completed",
    input: { path: "src/app.ts" },
    result: { content: "Edited src/app.ts (1 replacement)" },
  }
  await assertUntouched(hook, event)
})
