import { spawn } from "node:child_process"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { isAbsolute, relative, resolve, sep } from "node:path"
import { Plugin } from "@opencode/plugin"

const WARN_GAP_PER_SESSION_MS = 30_000
const CHECK_TIMEOUT_MS = 30_000
// The checker itself passes a bare BDD keyword only; a keyword that introduces a step description is the same comment.
const BDD_STEP = /^(given|when|then|arrange|act|assert)\b/i
// The checker ends its warning with one `<comments>` element holding one `<comment>` element per comment.
const COMMENTS_BLOCK = /<comments file="([^"]*)">\n([\s\S]*?)\n<\/comments>/
const COMMENT_ELEMENT = /^\t<comment line-number="\d+">([\s\S]*?)<\/comment>$/gm

type EditToolInput = { path: string; oldString: string; newString: string }
type WriteToolInput = { path: string; content: string }
type FileTool = "edit" | "write"
type CheckerInput =
  | { file_path: string; old_string: string; new_string: string }
  | { file_path: string; content: string }

type Options = {
  /** The checker to run instead of the one that comes with `@code-yeongyu/comment-checker`: a path, or the name of a command on `PATH`. */
  binary: string | undefined
  /** Sent as the checker's `--prompt` instead of its built-in text. `{{comments}}` expands to the comments that are still reported. */
  prompt: string | undefined
  /** Patterns matched case-insensitively against a comment without its markers. A match is not reported. */
  allow: string[]
  /** Globs of files that are not checked, relative to the project directory. `*` and `?` stay within one segment, `**` spans segments. */
  skipPaths: string[]
}

const require = createRequire(import.meta.url)

function resolveBinary(configured: string | undefined): string | null {
  try {
    return configured ?? require("@code-yeongyu/comment-checker").getBinaryPath()
  } catch (error) {
    console.error(`[comment-checker] disabled: ${(error as Error).message}`)
    return null
  }
}

function readOptions(raw: Readonly<Record<string, unknown>>): Options {
  const text = (name: "binary" | "prompt"): string | undefined => {
    const value = raw[name]
    if (value !== undefined && typeof value !== "string") {
      throw new Error(`comment-checker: "${name}" must be a string`)
    }
    return value
  }
  const list = (name: "allow" | "skipPaths"): string[] => {
    const value = raw[name]
    if (value === undefined) return []
    if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
      throw new Error(`comment-checker: "${name}" must be an array of strings`)
    }
    return value
  }
  return { binary: text("binary"), prompt: text("prompt"), allow: list("allow"), skipPaths: list("skipPaths") }
}

// `**/` also matches no directory at all, so `**/*.kt` covers a file at the root.
function globToRegExp(glob: string): RegExp {
  const source = glob.replace(/\*\*\/|\*\*|\*|\?|[^*?]+/g, (part) => {
    if (part === "**/") return "(?:.*/)?"
    if (part === "**") return ".*"
    if (part === "*") return "[^/]*"
    if (part === "?") return "[^/]"
    return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  })
  return new RegExp(`^${source}$`)
}

// The comment as the checker prints it, without the markers that make it a comment.
function commentText(comment: string): string {
  return comment
    .replace(/^\s*(\/\/|#|--|\/\*|\*|<!--)\s*/, "")
    .replace(/\s*(\*\/|-->)\s*$/, "")
    .trim()
}

function toCheckerInput(tool: FileTool, input: EditToolInput | WriteToolInput, before: string | undefined): CheckerInput {
  const { path } = input
  if (tool === "edit") {
    const { oldString, newString } = input as EditToolInput
    return { file_path: path, old_string: oldString, new_string: newString }
  }
  const { content } = input as WriteToolInput
  return before === undefined
    ? { file_path: path, content }
    : { file_path: path, old_string: before, new_string: content }
}

function check(binary: string, input: CheckerInput, prompt: string | undefined): Promise<string | undefined> {
  const hookInput = {
    session_id: "",
    tool_name: "content" in input ? "Write" : "Edit",
    transcript_path: "",
    cwd: process.cwd(),
    hook_event_name: "PostToolUse",
    tool_input: input,
  }
  const args = prompt === undefined ? ["check"] : ["check", "--prompt", prompt]
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args)
    const timer = setTimeout(() => child.kill("SIGKILL"), CHECK_TIMEOUT_MS)
    let stderr = ""
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString()
    })
    // EPIPE when the checker exits before reading stdin; the exit code still decides the outcome.
    child.stdin.on("error", () => {})
    child.on("error", (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      // The checker signals detected comments with exit code 2 and puts the warning on stderr.
      resolve(code === 2 ? stderr.trim() : undefined)
    })
    child.stdin.end(JSON.stringify(hookInput))
  })
}

// Removes the allowed comments from the checker's list. Nothing is left to report once the list is empty.
// A prompt without `{{comments}}` prints no list, so the warning goes out as the checker wrote it.
function withoutAllowed(warning: string, allowed: RegExp[]): string | undefined {
  const block = COMMENTS_BLOCK.exec(warning)
  if (block === null) return warning
  const kept = [...block[2].matchAll(COMMENT_ELEMENT)]
    .filter(([, text]) => !allowed.some((pattern) => pattern.test(commentText(text))))
    .map(([element]) => element)
  if (kept.length === 0) return undefined
  const { index } = block
  const list = `<comments file="${block[1]}">\n${kept.join("\n")}\n</comments>`
  return warning.slice(0, index) + list + warning.slice(index + block[0].length)
}

function withWarning<T>(content: string | ReadonlyArray<T> | undefined, warning: string) {
  if (content === undefined) return warning
  if (typeof content === "string") return `${content}\n\n${warning}`
  return [...content, { type: "text" as const, text: warning }]
}

export default Plugin.define({
  id: "comment-checker",
  async setup(ctx) {
    const { binary: configured, prompt, allow, skipPaths } = readOptions(ctx.options)
    const allowed = [BDD_STEP, ...allow.map((pattern) => new RegExp(pattern, "i"))]
    const skipped = skipPaths.map(globToRegExp)
    let binary = resolveBinary(configured)
    const lastWarningAt = new Map<string, number>()
    // The content a write replaces, by tool call, so that the comments it keeps are not reported as new.
    const replaced = new Map<string, string>()

    const fileOf = (input: EditToolInput | WriteToolInput) => resolve(ctx.location.directory, input.path)
    const isSkipped = (file: string) => {
      const path = relative(ctx.location.directory, file).split(sep).join("/")
      const target = path.startsWith("..") || isAbsolute(path) ? file : path
      return skipped.some((glob) => glob.test(target))
    }

    await ctx.tool.hook("execute.before", async (event) => {
      if (event.tool !== "write") return
      try {
        replaced.set(event.id, await readFile(fileOf(event.input as WriteToolInput), "utf8"))
      } catch {
        // A file that cannot be read, such as one that does not exist yet, leaves nothing to diff against.
      }
    })

    await ctx.tool.hook("execute.after", async (event) => {
      const before = replaced.get(event.id)
      replaced.delete(event.id)
      if (binary === null || event.status !== "completed") return
      if (event.tool !== "edit" && event.tool !== "write") return
      const input = event.input as EditToolInput | WriteToolInput
      if (isSkipped(fileOf(input))) return
      const last = lastWarningAt.get(event.sessionID) ?? 0
      if (Date.now() - last < WARN_GAP_PER_SESSION_MS) return

      let warning: string | undefined
      try {
        warning = await check(binary, toCheckerInput(event.tool, input, before), prompt)
      } catch (error) {
        binary = null
        console.error(`[comment-checker] disabled: ${(error as Error).message}`)
        return
      }
      warning = warning === undefined ? undefined : withoutAllowed(warning, allowed)
      if (warning === undefined) return
      lastWarningAt.set(event.sessionID, Date.now())

      event.result = { ...event.result, content: withWarning(event.result.content, warning) }
    })
  },
})
