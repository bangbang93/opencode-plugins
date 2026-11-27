import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { type TestContext } from "node:test"
import { Plugin } from "@opencode/plugin"
import plugin from "./index.ts"

type BeforeEvent = { tool: string; sessionID: string; input: unknown }
type AfterEvent = { tool: string; sessionID: string; status: "completed"; input: unknown; result: object }
  | { tool: string; sessionID: string; status: "error"; input: unknown; error: { message: string } }
type HookEvent = BeforeEvent | AfterEvent
type Project = {
  directory: string
  before: (event: BeforeEvent) => Promise<void>
  after: (event: AfterEvent) => Promise<void>
}

const BLOCKED = /File already exists: existing\.txt\. Read it with the read tool before you overwrite it\./

async function setup(t: TestContext): Promise<Project> {
  const directory = mkdtempSync(join(tmpdir(), "write-existing-file-guard-"))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  writeFileSync(join(directory, "existing.txt"), "original\n")
  mkdirSync(join(directory, "src"))
  writeFileSync(join(directory, "src", "app.ts"), "export {}\n")
  symlinkSync("existing.txt", join(directory, "link.txt"))

  const registered = new Map<string, (event: HookEvent) => Promise<void>>()
  const ctx = {
    location: { directory },
    tool: {
      async hook(name: string, callback: (event: HookEvent) => Promise<void>) {
        registered.set(name, callback)
        return { dispose: async () => {} }
      },
    },
  } as unknown as Plugin.Context
  await plugin.setup(ctx)
  const hook = (name: string) => {
    const callback = registered.get(name)
    if (callback === undefined) throw new Error(`the plugin did not register "${name}"`)
    return callback
  }
  return {
    directory,
    before: (event) => hook("execute.before")(event),
    after: (event) => hook("execute.after")(event),
  }
}

function read(
  project: Project,
  path: string,
  sessionID = "session",
  status: "completed" | "error" = "completed",
): Promise<void> {
  const event: AfterEvent =
    status === "completed"
      ? { tool: "read", sessionID, status, input: { path }, result: { content: "1: original" } }
      : { tool: "read", sessionID, status, input: { path }, error: { message: `Unable to read ${path}` } }
  return project.after(event)
}

function write(project: Project, path: string, sessionID = "session"): Promise<void> {
  return project.before({ tool: "write", sessionID, input: { path, content: "replaced\n" } })
}

test("a session that has not read the file cannot overwrite it", async (t) => {
  const project = await setup(t)
  await assert.rejects(write(project, "existing.txt"), BLOCKED)
})

test("a file that does not exist yet can be written without a read", async (t) => {
  const project = await setup(t)
  await assert.doesNotReject(write(project, "src/new.ts"))
})

test("a read allows one overwrite, and only one", async (t) => {
  const project = await setup(t)
  await read(project, "existing.txt")
  await assert.doesNotReject(write(project, "existing.txt"))
  await assert.rejects(write(project, "existing.txt"), BLOCKED)
})

test("a failed read allows nothing and does not throw", async (t) => {
  const project = await setup(t)
  await assert.doesNotReject(read(project, "existing.txt", "session", "error"))
  await assert.rejects(write(project, "existing.txt"), BLOCKED)
})

test("a read of another file allows nothing", async (t) => {
  const project = await setup(t)
  await read(project, "src/app.ts")
  await assert.rejects(write(project, "existing.txt"), BLOCKED)
})

test("a completed write or edit grants nothing and does not throw", async (t) => {
  const project = await setup(t)
  for (const tool of ["write", "edit"]) {
    const completed: AfterEvent = { tool, sessionID: "session", status: "completed", input: { path: "existing.txt" }, result: {} }
    await assert.doesNotReject(project.after(completed))
  }
  await assert.rejects(write(project, "existing.txt"), BLOCKED)
})

test("sessions do not share reads", async (t) => {
  const project = await setup(t)
  await read(project, "existing.txt", "one")
  await assert.rejects(write(project, "existing.txt", "two"), BLOCKED)
  await assert.doesNotReject(write(project, "existing.txt", "one"))
})

test("an overwrite ends what other sessions have read", async (t) => {
  const project = await setup(t)
  await read(project, "existing.txt", "one")
  await read(project, "existing.txt", "two")
  await write(project, "existing.txt", "one")
  await assert.rejects(write(project, "existing.txt", "two"), BLOCKED)
})

test("a .. segment and an absolute path lead to the same file", async (t) => {
  const project = await setup(t)
  await read(project, "./src/../existing.txt")
  await assert.doesNotReject(write(project, join(project.directory, "existing.txt")))
})

test("a symlink and its target lead to the same file", async (t) => {
  const project = await setup(t)
  await read(project, "link.txt")
  await assert.doesNotReject(write(project, "existing.txt"))
  await read(project, "link.txt")
  await assert.doesNotReject(write(project, "link.txt"))
})

test("files outside the project directory are not guarded", async (t) => {
  const project = await setup(t)
  const outside = mkdtempSync(join(tmpdir(), "write-existing-file-guard-outside-"))
  t.after(() => rmSync(outside, { recursive: true, force: true }))
  writeFileSync(join(outside, "existing.txt"), "original\n")
  await assert.doesNotReject(write(project, join(outside, "existing.txt")))
})

test("the before hook inspects only write", async (t) => {
  const project = await setup(t)
  for (const tool of ["read", "edit", "patch"]) {
    const event: BeforeEvent = { tool, sessionID: "session", input: { path: "existing.txt" } }
    await assert.doesNotReject(project.before(event))
  }
})

test("a session is forgotten at 256 sessions when it is the least recently used", async (t) => {
  const project = await setup(t)
  for (let i = 0; i < 256; i++) await read(project, "existing.txt", `session-${i}`)
  await read(project, "existing.txt", "session-256")
  await assert.rejects(write(project, "existing.txt", "session-0"), BLOCKED)
  await assert.doesNotReject(write(project, "existing.txt", "session-1"))
})

test("a session keeps its 1024 most recently read files", async (t) => {
  const project = await setup(t)
  await read(project, "existing.txt")
  for (let i = 0; i < 1023; i++) await read(project, `file-${i}`)
  await read(project, "src/app.ts")
  await assert.rejects(write(project, "existing.txt"), BLOCKED)
  await assert.doesNotReject(write(project, "src/app.ts"))
})

test("reading a file again keeps it when the cap is reached", async (t) => {
  const project = await setup(t)
  await read(project, "existing.txt")
  for (let i = 0; i < 1023; i++) await read(project, `file-${i}`)
  await read(project, "existing.txt")
  await read(project, "src/app.ts")
  await assert.doesNotReject(write(project, "existing.txt"))
})
