import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { type TestContext } from "node:test"
import { Plugin } from "@opencode/plugin"
import bundle from "./index.ts"

type BeforeEvent = { tool: string; sessionID: string; input: unknown }
type AfterEvent = { tool: string; sessionID: string; status: "completed"; input: unknown; result: { content: string } }
  | { tool: string; sessionID: string; status: "error"; input: unknown; error: { message: string } }
type HookEvent = BeforeEvent | AfterEvent
type Project = {
  before: (event: BeforeEvent) => Promise<void>
  after: (event: AfterEvent) => Promise<void>
}

async function setup(t: TestContext, options: Readonly<Record<string, unknown>> = {}): Promise<Project> {
  const directory = mkdtempSync(join(tmpdir(), "opencode-aio-"))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  writeFileSync(join(directory, "existing.txt"), "original\n")

  const registered = new Map<string, Array<(event: HookEvent) => Promise<void>>>()
  const ctx = {
    location: { directory },
    options,
    tool: {
      async hook(name: string, callback: (event: HookEvent) => Promise<void>) {
        registered.set(name, [...(registered.get(name) ?? []), callback])
        return { dispose: async () => {} }
      },
    },
  } as unknown as Plugin.Context
  await bundle.setup(ctx)

  const dispatch = async (name: string, event: HookEvent) => {
    for (const hook of registered.get(name) ?? []) await hook(event)
  }
  return {
    before: (event) => dispatch("execute.before", event),
    after: (event) => dispatch("execute.after", event),
  }
}

test("a comment added with edit is reported", async (t) => {
  const project = await setup(t)
  const event: AfterEvent = {
    tool: "edit",
    sessionID: "session",
    status: "completed",
    input: {
      path: "/project/src/total.ts",
      oldString: "const total = price * quantity\n",
      newString: "// TODO: refactor this later\nconst total = price * quantity\n",
    },
    result: { content: "Edited /project/src/total.ts (1 replacement)" },
  }
  await project.after(event)
  if (event.status !== "completed") return
  assert.match(event.result.content, /^Edited .+\n\n[\s\S]*DETECTED/)
})

test("a bundled plugin reads its options from under its id", async (t) => {
  const project = await setup(t, { "comment-checker": { allow: ["^TODO"] } })
  const event: AfterEvent = {
    tool: "edit",
    sessionID: "session",
    status: "completed",
    input: {
      path: "/project/src/total.ts",
      oldString: "const total = price * quantity\n",
      newString: "// TODO: refactor this later\nconst total = price * quantity\n",
    },
    result: { content: "Edited /project/src/total.ts (1 replacement)" },
  }
  await project.after(event)
  if (event.status !== "completed") return
  assert.equal(event.result.content, "Edited /project/src/total.ts (1 replacement)")
})

test("a failed edit carries the reminder to read the file", async (t) => {
  const project = await setup(t)
  const message = "Could not find oldString in sample.ts. It must match exactly, including whitespace and indentation."
  const event: AfterEvent = { tool: "edit", sessionID: "session", status: "error", input: { path: "sample.ts" }, error: { message } }
  await project.after(event)
  if (event.status !== "error") return
  assert.ok(event.error.message.startsWith(`${message}\n\n[edit-error-recovery]`), event.error.message)
})

test("cat of one file is blocked", async (t) => {
  const project = await setup(t)
  await assert.rejects(
    project.before({ tool: "shell", sessionID: "session", input: { command: "cat existing.txt" } }),
    /Use the read tool instead/,
  )
})

test("an existing file can be overwritten only after a read", async (t) => {
  const project = await setup(t)
  const write: BeforeEvent = { tool: "write", sessionID: "session", input: { path: "existing.txt", content: "replaced\n" } }
  await assert.rejects(project.before(write), /File already exists: existing\.txt/)
  const read: AfterEvent = {
    tool: "read",
    sessionID: "session",
    status: "completed",
    input: { path: "existing.txt" },
    result: { content: "1: original" },
  }
  await project.after(read)
  await assert.doesNotReject(project.before(write))
})
