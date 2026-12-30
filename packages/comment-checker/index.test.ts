import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { type TestContext } from "node:test"
import { Plugin } from "@opencode/plugin"
import plugin from "./index.ts"

type TextPart = { type: "text"; text: string }
type Content = string | ReadonlyArray<TextPart>
type BeforeEvent = { tool: string; sessionID: string; id: string; input: unknown }
type Completed = BeforeEvent & { status: "completed"; result: { content?: Content } }
type AfterEvent = Completed | { tool: string; sessionID: string; id: string; status: "error"; input: unknown }
type HookEvent = BeforeEvent | AfterEvent
type Project = {
  before: (event: BeforeEvent) => Promise<void>
  after: (event: AfterEvent) => Promise<void>
}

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

function tempProject(): string {
  return mkdtempSync(join(tmpdir(), "comment-checker-"))
}

async function setup(
  t: TestContext,
  options: Readonly<Record<string, unknown>> = {},
  directory = tempProject(),
): Promise<Project> {
  t.after(() => rmSync(directory, { recursive: true, force: true }))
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
  await plugin.setup(ctx)
  const dispatch = async (name: string, event: HookEvent) => {
    for (const hook of registered.get(name) ?? []) await hook(event)
  }
  if (!registered.has("execute.before") || !registered.has("execute.after")) {
    throw new Error("the plugin did not register both hooks")
  }
  return {
    before: (event) => dispatch("execute.before", event),
    after: (event) => dispatch("execute.after", event),
  }
}

function completed(tool: string, input: unknown, content?: Content, sessionID = "session", id = "call"): Completed {
  return { tool, sessionID, id, status: "completed", input, result: content === undefined ? {} : { content } }
}

function textOf(event: Completed): string {
  const { content } = event.result
  if (typeof content !== "string") throw new Error(`expected string content, got ${typeof content}`)
  return content
}

function commentListOf(event: Completed): string {
  const text = textOf(event)
  return text.slice(text.indexOf("<comments"))
}

function partsOf(event: Completed): ReadonlyArray<TextPart> {
  const { content } = event.result
  if (typeof content === "string" || content === undefined) {
    throw new Error(`expected array content, got ${typeof content}`)
  }
  return content
}

async function assertUntouched(project: Project, event: Completed): Promise<void> {
  const snapshot = structuredClone(event.result)
  await project.after(event)
  assert.deepEqual(event.result, snapshot)
}

test("edit that adds a comment: the warning is appended to string content", async (t) => {
  const project = await setup(t)
  const event = completed("edit", editAddingComment, "ok")
  await project.after(event)
  assert.match(textOf(event), /^ok\n\n[\s\S]*DETECTED/)
})

test("edit without a comment: the result is left untouched", async (t) => {
  const project = await setup(t)
  await assertUntouched(project, completed("edit", editWithoutComment, "ok"))
})

test("edit that keeps a comment already in the old text: the result is left untouched", async (t) => {
  const project = await setup(t)
  await assertUntouched(project, completed("edit", editKeepingComment, "ok"))
})

test("write that adds a comment and returns no content: the warning becomes the content", async (t) => {
  const project = await setup(t)
  const event = completed("write", writeAddingComment)
  await project.after(event)
  assert.match(textOf(event), DETECTED)
})

test("write that adds a comment: the warning is appended as a text part", async (t) => {
  const project = await setup(t)
  const event = completed("write", writeAddingComment, [{ type: "text", text: "line 1" }])
  await project.after(event)
  const parts = partsOf(event)
  assert.deepEqual(parts[0], { type: "text", text: "line 1" })
  assert.equal(parts.length, 2)
  assert.equal(parts[1].type, "text")
  assert.match(parts[1].text, DETECTED)
})

test("write without a comment: the result is left untouched", async (t) => {
  const project = await setup(t)
  await assertUntouched(project, completed("write", writeWithoutComment, "ok"))
})

test("a failed edit neither rejects nor gains a result", async (t) => {
  const project = await setup(t)
  const event: AfterEvent = { tool: "edit", sessionID: "session", id: "call", status: "error", input: editAddingComment }
  await assert.doesNotReject(project.after(event))
  assert.equal("result" in event, false)
})

test("other tools are left untouched", async (t) => {
  const project = await setup(t)
  await assertUntouched(project, completed("bash", { command: "echo hi" }, `# ${TODO}\n`))
})

test("a session gets one warning per 30 seconds", async (t) => {
  const project = await setup(t)
  const first = completed("edit", editAddingComment, "ok")
  const second = completed("edit", editAddingComment, "ok")
  await project.after(first)
  await project.after(second)
  assert.match(textOf(first), DETECTED)
  assert.equal(textOf(second), "ok")
})

test("the 30-second window opens only once a warning was delivered", async (t) => {
  const project = await setup(t)
  const quiet = completed("edit", editWithoutComment, "ok")
  const loud = completed("edit", editAddingComment, "ok")
  await project.after(quiet)
  await project.after(loud)
  assert.equal(textOf(quiet), "ok")
  assert.match(textOf(loud), DETECTED)
})

test("sessions are throttled separately", async (t) => {
  const project = await setup(t)
  const first = completed("edit", editAddingComment, "ok", "session-1")
  const second = completed("edit", editAddingComment, "ok", "session-2")
  await project.after(first)
  await project.after(second)
  assert.match(textOf(first), DETECTED)
  assert.match(textOf(second), DETECTED)
})

test("a BDD or AAA keyword that introduces a step description is not reported", async (t) => {
  const project = await setup(t)
  const input = {
    ...editAddingComment,
    newString: "// Arrange: a logged-in user\n// Act: run the job\n// then: the row is written\nconst total = price * quantity\n",
  }
  await assertUntouched(project, completed("edit", input, "ok"))
})

test("allowed comments are removed from the list of a warning that still reports others", async (t) => {
  const project = await setup(t)
  const input = {
    ...editAddingComment,
    newString: `// given: a user with one project\n// ${TODO}\nconst total = price * quantity\n`,
  }
  const event = completed("edit", input, "ok")
  await project.after(event)
  const text = textOf(event)
  assert.match(text, DETECTED)
  assert.equal(commentListOf(event), `<comments file="/project/src/total.ts">\n\t<comment line-number="2">// ${TODO}</comment>\n</comments>`)
})

test('"allow" patterns drop the comments they match and keep the rest', async (t) => {
  const project = await setup(t, { allow: ["^准备", "^断言[:：]"] })
  const input = {
    ...editAddingComment,
    newString: "// 准备：已登录用户\n// 断言：写入一行\n// 执行\nconst total = price * quantity\n",
  }
  const event = completed("edit", input, "ok")
  await project.after(event)
  assert.equal(commentListOf(event), `<comments file="/project/src/total.ts">\n\t<comment line-number="3">// 执行</comment>\n</comments>`)
})

test('"skipPaths" globs leave matching files unchecked and other files checked', async (t) => {
  const directory = tempProject()
  const project = await setup(t, { skipPaths: ["**/*Test.kt", "src/test/**"] }, directory)
  const editOf = (path: string) => completed("edit", { ...editAddingComment, path: join(directory, path) }, "ok")
  await assertUntouched(project, editOf("src/UserTest.kt"))
  await assertUntouched(project, editOf("src/test/total.ts"))
  const event = editOf("src/total.ts")
  await project.after(event)
  assert.match(textOf(event), DETECTED)
})

test('"prompt" replaces the built-in text and still loses the allowed comments', async (t) => {
  const project = await setup(t, { prompt: "Comments left:\n{{comments}}" })
  const input = { ...editAddingComment, newString: `// given: a user\n// ${TODO}\nconst total = price * quantity\n` }
  const event = completed("edit", input, "ok")
  await project.after(event)
  assert.equal(
    textOf(event),
    `ok\n\nComments left:\n<comments file="/project/src/total.ts">\n\t<comment line-number="2">// ${TODO}</comment>\n</comments>`,
  )
})

test('a "prompt" without {{comments}} goes out as written, so "allow" cannot apply to it', async (t) => {
  const project = await setup(t, { prompt: "Explain the comments.", allow: ["^TODO"] })
  const event = completed("edit", editAddingComment, "ok")
  await project.after(event)
  assert.equal(textOf(event), "ok\n\nExplain the comments.")
})

test("a write that keeps the comments of the file it replaces reports only what it adds", async (t) => {
  const directory = tempProject()
  const file = join(directory, "UserTest.kt")
  const original = '// Arrange: a logged-in user\nval user = login("a")\n'
  writeFileSync(file, original)
  const project = await setup(t, {}, directory)

  const kept = completed("write", { path: file, content: `${original}val result = run(user)\n` }, "ok", "session", "call-1")
  await project.before(kept)
  await project.after(kept)
  assert.equal(textOf(kept), "ok")

  const extended = completed("write", { path: file, content: `${original}// hack\nval result = run(user)\n` }, "ok", "session", "call-2")
  await project.before(extended)
  await project.after(extended)
  assert.equal(commentListOf(extended), `<comments file="${file}">\n\t<comment line-number="3">// hack</comment>\n</comments>`)
})

test("a write of a file that does not exist yet reports every comment in it", async (t) => {
  const project = await setup(t)
  const event = completed("write", { ...writeAddingComment, path: "/project/src/new.py" }, "ok")
  await project.before(event)
  await project.after(event)
  assert.match(textOf(event), DETECTED)
})

test('"binary" runs that checker instead of the packaged one', async (t) => {
  const directory = tempProject()
  const binary = join(directory, "checker")
  writeFileSync(binary, '#!/bin/sh\necho "reported by the configured checker" >&2\nexit 2\n', { mode: 0o755 })
  const project = await setup(t, { binary }, directory)
  const event = completed("edit", editWithoutComment, "ok")
  await project.after(event)
  assert.equal(textOf(event), "ok\n\nreported by the configured checker")
})

test("a patch is checked file by file from the lines its hunks remove and add, and reported as one warning", async (t) => {
  const directory = tempProject()
  const project = await setup(t, { prompt: "Comments left:\n{{comments}}", skipPaths: ["**/*Test.kt"] }, directory)
  const content = "Success. Updated the following files:\nM src/a.ts\nM src/b.ts\nA src/c.py\nM src/UserTest.kt"
  const event = completed(
    "patch",
    {
      patchText: [
        "*** Begin Patch",
        "*** Update File: src/a.ts",
        "@@",
        " // hack",
        "-val total = 0",
        "+val total = 1",
        "*** Update File: src/b.ts",
        "@@ val price",
        "-// old hack",
        "+val price = 1",
        `+// ${TODO}`,
        "*** Add File: src/c.py",
        `+# ${TODO}`,
        '+print("hi")',
        "*** Update File: src/UserTest.kt",
        "@@",
        `+// ${TODO}`,
        "*** End Patch",
      ].join("\n"),
    },
    content,
  )
  await project.after(event)
  assert.equal(
    textOf(event),
    `${content}\n\nComments left:\n` +
      `<comments file="${join(directory, "src/b.ts")}">\n\t<comment line-number="2">// ${TODO}</comment>\n</comments>\n` +
      `<comments file="${join(directory, "src/c.py")}">\n\t<comment line-number="1"># ${TODO}</comment>\n</comments>`,
  )
})

test("a patch that moves a file checks the destination and a move without an added line checks nothing", async (t) => {
  const directory = tempProject()
  const project = await setup(t, { prompt: "Comments left:\n{{comments}}" }, directory)
  const event = completed(
    "patch",
    {
      patchText: [
        "*** Begin Patch",
        "*** Update File: old.ts",
        "*** Move to: new.ts",
        "@@",
        "-const total = 0",
        `+// ${TODO}`,
        "+const total = 0",
        "*** Update File: keep.ts",
        "*** Move to: kept.ts",
        "@@",
        " // hack",
        "*** End Patch",
      ].join("\n"),
    },
    "Success. Updated the following files:\nM new.ts\nM kept.ts",
  )
  await project.after(event)
  assert.equal(
    textOf(event),
    `Success. Updated the following files:\nM new.ts\nM kept.ts\n\nComments left:\n` +
      `<comments file="${join(directory, "new.ts")}">\n\t<comment line-number="1">// ${TODO}</comment>\n</comments>`,
  )
})

test("an option of the wrong type fails the setup with its name", async () => {
  const cases = [
    [{ allow: "TODO" }, 'comment-checker: "allow" must be an array of strings'],
    [{ skipPaths: "src/**" }, 'comment-checker: "skipPaths" must be an array of strings'],
    [{ binary: 42 }, 'comment-checker: "binary" must be a string'],
    [{ prompt: 42 }, 'comment-checker: "prompt" must be a string'],
  ]
  for (const [options, message] of cases) {
    const ctx = { location: { directory: "/project" }, options } as unknown as Plugin.Context
    await assert.rejects(async () => plugin.setup(ctx), (error: Error) => error.message === message)
  }
})
