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
// The header of every file a patch writes. `*** Move to:` follows an update header and names where that write lands.
const PATCH_HEADER = /^\*\*\* (Add File|Update File|Delete File|Move to): (.+)$/

type EditToolInput = { path: string; oldString: string; newString: string }
type WriteToolInput = { path: string; content: string }
type PatchToolInput = { patchText: string }
type FileTool = "edit" | "write" | "patch"
type CheckerInput =
  | { file_path: string; old_string: string; new_string: string }
  | { file_path: string; content: string }
// `oldText` is undefined for a file that did not exist.
type Change = { file: string; oldText: string | undefined; newText: string }
type PatchEdit = { path: string; oldText: string | undefined; newText: string }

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

// `-` lines are the old text, `+` lines the new one and context lines neither, so a comment a hunk leaves in place
// is never reported. A file the patch adds is new text only; a file with no added line is not returned.
function parsePatch(patchText: string): PatchEdit[] {
  const edits: Array<{ path: string; type: string; oldLines: string[]; newLines: string[] }> = []
  let open = { path: "", type: "", oldLines: [] as string[], newLines: [] as string[] }
  for (const raw of patchText.split("\n")) {
    const line = raw.replace(/\r$/, "")
    // Inside an update hunk only an unindented header ends the hunk; an indented one is a context line.
    const head = open.type === "Update File" ? line.trimEnd() : line.trim()
    if (head === "*** End Patch") break
    const header = PATCH_HEADER.exec(head)
    if (header !== null) {
      const [, type, path] = header
      if (type === "Move to") open.path = path.trim()
      else {
        open = { path: path.trim(), type, oldLines: [], newLines: [] }
        if (type !== "Delete File") edits.push(open)
      }
      continue
    }
    if (head.startsWith("***") || head.startsWith("@@")) continue
    if (open.type === "Add File" && line.startsWith("+")) open.newLines.push(line.slice(1))
    if (open.type !== "Update File" || line === "" || line.startsWith(" ")) continue
    if (line.startsWith("-")) open.oldLines.push(line.slice(1))
    if (line.startsWith("+")) open.newLines.push(line.slice(1))
  }
  return edits.flatMap(({ path, oldLines, newLines }) =>
    newLines.length === 0 ? [] : [{ path, oldText: oldLines.length === 0 ? undefined : oldLines.join("\n"), newText: newLines.join("\n") }],
  )
}

function toCheckerInput({ file, oldText, newText }: Change): CheckerInput {
  return oldText === undefined
    ? { file_path: file, content: newText }
    : { file_path: file, old_string: oldText, new_string: newText }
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

// The checker's text once, then the comments that are still reported, one list per file. Nothing is left to
// report once every list is empty. A prompt without `{{comments}}` prints no list, so that warning goes out as written.
function mergedWarning(warnings: string[], allowed: RegExp[]): string | undefined {
  let text: string | undefined
  const lists: string[] = []
  for (const warning of warnings) {
    const block = COMMENTS_BLOCK.exec(warning)
    if (block === null) {
      text ??= warning
      continue
    }
    const kept = [...block[2].matchAll(COMMENT_ELEMENT)]
      .filter(([, comment]) => !allowed.some((pattern) => pattern.test(commentText(comment))))
      .map(([element]) => element)
    if (kept.length === 0) continue
    text ??= warning.slice(0, block.index)
    lists.push(`<comments file="${block[1]}">\n${kept.join("\n")}\n</comments>`)
  }
  return text === undefined ? undefined : text + lists.join("\n")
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

    const fileOf = (path: string) => resolve(ctx.location.directory, path)
    const isSkipped = (file: string) => {
      const path = relative(ctx.location.directory, file).split(sep).join("/")
      const target = path.startsWith("..") || isAbsolute(path) ? file : path
      return skipped.some((glob) => glob.test(target))
    }
    const changesOf = (tool: FileTool, input: unknown, before: string | undefined): Change[] => {
      if (tool === "edit") {
        const { path, oldString, newString } = input as EditToolInput
        return [{ file: fileOf(path), oldText: oldString, newText: newString }]
      }
      if (tool === "write") {
        const { path, content } = input as WriteToolInput
        return [{ file: fileOf(path), oldText: before, newText: content }]
      }
      return parsePatch((input as PatchToolInput).patchText).map(({ path, oldText, newText }) => ({ file: fileOf(path), oldText, newText }))
    }

    await ctx.tool.hook("execute.before", async (event) => {
      if (event.tool !== "write") return
      try {
        replaced.set(event.id, await readFile(fileOf((event.input as WriteToolInput).path), "utf8"))
      } catch {
        // A file that cannot be read, such as one that does not exist yet, leaves nothing to diff against.
      }
    })

    await ctx.tool.hook("execute.after", async (event) => {
      const before = replaced.get(event.id)
      replaced.delete(event.id)
      if (binary === null || event.status !== "completed") return
      if (event.tool !== "edit" && event.tool !== "write" && event.tool !== "patch") return
      const last = lastWarningAt.get(event.sessionID) ?? 0
      if (Date.now() - last < WARN_GAP_PER_SESSION_MS) return

      const warnings: string[] = []
      for (const change of changesOf(event.tool, event.input, before)) {
        if (isSkipped(change.file)) continue
        let warning: string | undefined
        try {
          warning = await check(binary, toCheckerInput(change), prompt)
        } catch (error) {
          binary = null
          console.error(`[comment-checker] disabled: ${(error as Error).message}`)
          return
        }
        if (warning !== undefined) warnings.push(warning)
      }
      const warning = mergedWarning(warnings, allowed)
      if (warning === undefined) return
      lastWarningAt.set(event.sessionID, Date.now())

      event.result = { ...event.result, content: withWarning(event.result.content, warning) }
    })
  },
})
