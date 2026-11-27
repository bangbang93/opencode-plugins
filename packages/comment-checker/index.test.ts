import assert from "node:assert/strict"
import test from "node:test"
import { Plugin } from "@opencode/plugin"
import plugin from "./index.ts"

type TextPart = { type: "text"; text: string }
type Content = string | ReadonlyArray<TextPart>
type Completed = {
  tool: string
  sessionID: string
  status: "completed"
  input: unknown
  result: { content?: Content }
}
type AfterEvent = Completed | { tool: string; sessionID: string; status: "error"; input: unknown }

const TODO = "TODO: refactor this later"
const DETECTED = /DETECTED/

const editAddingComment = {
  path: "/project/src/total.ts",
  oldString: "const total = price * quantity\n",
  newString: `// ${TODO}\nconst total = price * quantity\n`,
}
const editWithoutComment = { ...editAddingComment, newString: "const total = price * quantity * tax\n" }
const editKeepingComment = {
  ...editAddingComment,
  oldString: editAddingComment.newString,
  newString: `// ${TODO}\nconst total = price * quantity * tax\n`,
}
const writeAddingComment = { path: "/project/app.py", content: `# ${TODO}\nprint("hi")\n` }
const writeWithoutComment = { ...writeAddingComment, content: 'print("hi")\n' }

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

function completed(tool: string, input: unknown, content?: Content, sessionID = "session"): Completed {
  return content === undefined
    ? { tool, sessionID, status: "completed", input, result: {} }
    : { tool, sessionID, status: "completed", input, result: { content } }
}

function textOf(event: Completed): string {
  const { content } = event.result
  if (typeof content !== "string") throw new Error(`expected string content, got ${typeof content}`)
  return content
}

function partsOf(event: Completed): ReadonlyArray<TextPart> {
  const { content } = event.result
  if (typeof content === "string" || content === undefined) {
    throw new Error(`expected array content, got ${typeof content}`)
  }
  return content
}

async function assertUntouched(hook: (event: AfterEvent) => Promise<void>, event: Completed): Promise<void> {
  const snapshot = structuredClone(event.result)
  await hook(event)
  assert.deepEqual(event.result, snapshot)
}

test("edit that adds a comment: the warning is appended to string content", async () => {
  const hook = await loadHook()
  const event = completed("edit", editAddingComment, "ok")
  await hook(event)
  assert.match(textOf(event), /^ok\n\n[\s\S]*DETECTED/)
})

test("edit without a comment: the result is left untouched", async () => {
  const hook = await loadHook()
  await assertUntouched(hook, completed("edit", editWithoutComment, "ok"))
})

test("edit that keeps a comment already in the old text: the result is left untouched", async () => {
  const hook = await loadHook()
  await assertUntouched(hook, completed("edit", editKeepingComment, "ok"))
})

test("write that adds a comment and returns no content: the warning becomes the content", async () => {
  const hook = await loadHook()
  const event = completed("write", writeAddingComment)
  await hook(event)
  assert.match(textOf(event), DETECTED)
})

test("write that adds a comment: the warning is appended as a text part", async () => {
  const hook = await loadHook()
  const event = completed("write", writeAddingComment, [{ type: "text", text: "line 1" }])
  await hook(event)
  const parts = partsOf(event)
  assert.deepEqual(parts[0], { type: "text", text: "line 1" })
  assert.equal(parts.length, 2)
  assert.equal(parts[1].type, "text")
  assert.match(parts[1].text, DETECTED)
})

test("write without a comment: the result is left untouched", async () => {
  const hook = await loadHook()
  await assertUntouched(hook, completed("write", writeWithoutComment, "ok"))
})

test("a failed edit neither rejects nor gains a result", async () => {
  const hook = await loadHook()
  const event: AfterEvent = { tool: "edit", sessionID: "session", status: "error", input: editAddingComment }
  await assert.doesNotReject(hook(event))
  assert.equal("result" in event, false)
})

test("other tools are left untouched", async () => {
  const hook = await loadHook()
  await assertUntouched(hook, completed("bash", { command: "echo hi" }, `# ${TODO}\n`))
})

test("a session gets one warning per 30 seconds", async () => {
  const hook = await loadHook()
  const first = completed("edit", editAddingComment, "ok")
  const second = completed("edit", editAddingComment, "ok")
  await hook(first)
  await hook(second)
  assert.match(textOf(first), DETECTED)
  assert.equal(textOf(second), "ok")
})

test("the 30-second window opens only once a warning was delivered", async () => {
  const hook = await loadHook()
  const quiet = completed("edit", editWithoutComment, "ok")
  const loud = completed("edit", editAddingComment, "ok")
  await hook(quiet)
  await hook(loud)
  assert.equal(textOf(quiet), "ok")
  assert.match(textOf(loud), DETECTED)
})

test("sessions are throttled separately", async () => {
  const hook = await loadHook()
  const first = completed("edit", editAddingComment, "ok", "session-1")
  const second = completed("edit", editAddingComment, "ok", "session-2")
  await hook(first)
  await hook(second)
  assert.match(textOf(first), DETECTED)
  assert.match(textOf(second), DETECTED)
})
