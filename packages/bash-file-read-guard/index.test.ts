import assert from "node:assert/strict"
import test from "node:test"
import { Plugin } from "@opencode/plugin"
import plugin from "./index.ts"

type BeforeEvent = { tool: string; sessionID: string; input: unknown }

const BLOCKED = [
  "cat sample.ts",
  "  cat sample.ts  ",
  "\n\tcat ./notes/todo.md",
  "cat *.md",
  "head sample.ts",
  "head -n 20 sample.ts",
  "tail sample.ts",
  "tail -n 5 src/app.ts",
]

const ALLOWED = [
  "cat",
  "cat -n sample.ts",
  "cat -n 20 sample.ts",
  "cat a.txt b.txt",
  'cat "my file.txt"',
  "cat sample.ts | grep const",
  "cat a.txt; cat b.txt",
  "cat a.txt && ls",
  "echo cat sample.ts",
  "cd src && cat app.ts",
  "concat sample.ts",
  "head -c 100 sample.ts",
  "head -n 20a sample.ts",
]

async function loadHook(): Promise<(event: BeforeEvent) => Promise<void>> {
  let hook: ((event: BeforeEvent) => Promise<void>) | undefined
  const ctx = {
    tool: {
      async hook(name: string, callback: (event: BeforeEvent) => Promise<void>) {
        if (name === "execute.before") hook = callback
        return { dispose: async () => {} }
      },
    },
  } as unknown as Plugin.Context
  await plugin.setup(ctx)
  if (hook === undefined) throw new Error('the plugin did not register "execute.before"')
  return hook
}

const shell = (command: unknown, tool = "shell"): BeforeEvent => ({ tool, sessionID: "session", input: { command } })

for (const command of BLOCKED) {
  test(`${JSON.stringify(command)} is blocked`, async () => {
    const hook = await loadHook()
    await assert.rejects(hook(shell(command)), /Use the read tool instead/)
  })
}

test("the same command is blocked when the model called the tool bash", async () => {
  const hook = await loadHook()
  await assert.rejects(hook(shell("cat sample.ts", "bash")), /Use the read tool instead/)
})

for (const command of ALLOWED) {
  test(`${JSON.stringify(command)} is left to the tool`, async () => {
    const hook = await loadHook()
    const event = shell(command)
    const snapshot = structuredClone(event)
    await hook(event)
    assert.deepEqual(event, snapshot)
  })
}

test("a call without a string command is left alone", async () => {
  const hook = await loadHook()
  for (const input of [{}, { command: 123 }, { command: null }, { command: ["cat sample.ts"] }]) {
    const event: BeforeEvent = { tool: "shell", sessionID: "session", input }
    const snapshot = structuredClone(event)
    await hook(event)
    assert.deepEqual(event, snapshot)
  }
})

test("other tools are left alone", async () => {
  const hook = await loadHook()
  for (const tool of ["write", "read", "edit", "glob"]) {
    const event: BeforeEvent = { tool, sessionID: "session", input: { command: "cat sample.ts" } }
    const snapshot = structuredClone(event)
    await hook(event)
    assert.deepEqual(event, snapshot)
  }
})
