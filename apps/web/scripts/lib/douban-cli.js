/**
 * Thin wrapper around the `douban` CLI used by the movie sync scripts.
 *
 * The CLI is invoked as a subprocess so that the repository does not need its
 * own HTTP client, cookie handling or HTML scraping: `douban` already owns the
 * anti-bot behaviour, the 15-item upstream paging and the session fallback.
 */
import { spawn } from 'node:child_process'
import process from 'node:process'

/**
 * Error codes that always mean "slow down".
 *
 * `HTTP_ERROR` is deliberately absent: the CLI uses it for any non-2xx upstream
 * response, so it covers both a rate limit and one malformed subject id. It is
 * classified from the message instead.
 */
export const RATE_LIMITED_CODES = new Set([
  'RATE_LIMITED',
  'ANTIBOT',
  'VERIFICATION_REQUIRED',
])

/** Signals in an error message that mean the request itself was throttled. */
const THROTTLE_PATTERN =
  /rate.?limit|ip_rate_limit|请求过于频繁|访问过于频繁|安全验证|反爬|anti-?bot|verification|HTTP 429|HTTP 403/i

/**
 * Douban reports an IP-level throttle as HTTP 400 with `subject_ip_rate_limit`,
 * which the CLI surfaces as a bare "HTTP 400". A 400 whose message is only the
 * status line is most often this throttle rather than a bad subject id, and
 * retrying it just deepens the block, so it counts as throttled.
 */
const BARE_HTTP_400_PATTERN = /^HTTP 400\b/i

export function isThrottled(code, message) {
  if (RATE_LIMITED_CODES.has(code)) return true
  const text = String(message ?? '')
  if (THROTTLE_PATTERN.test(text)) return true
  return BARE_HTTP_400_PATTERN.test(text.trim())
}

export class DoubanCliError extends Error {
  constructor(message, options = {}) {
    super(message)
    this.name = 'DoubanCliError'
    this.code = options.code ?? 'DOUBAN_CLI_ERROR'
    this.retryable = options.retryable ?? false
  }
}

function parseErrorPayload(stderr) {
  const text = (stderr || '').trim()
  if (!text) return null

  const line = text
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.startsWith('{'))
    .pop()

  if (!line) return null

  try {
    const parsed = JSON.parse(line)
    if (parsed && typeof parsed === 'object' && parsed.error) {
      return {
        code:
          typeof parsed.error.code === 'string' ? parsed.error.code : 'UNKNOWN',
        message:
          typeof parsed.error.message === 'string'
            ? parsed.error.message
            : 'douban command failed',
        suggestion:
          typeof parsed.error.suggestion === 'string'
            ? parsed.error.suggestion
            : '',
      }
    }
  } catch {
    return null
  }

  return null
}

/**
 * Resolve how to invoke the CLI.
 *
 * A global `douban` needs a privileged install step that a Vercel build does
 * not have, so `npx` from the npm registry is the fallback. Callers can force
 * one with DOUBAN_CLI_BIN or disable network access with DOUBAN_CLI_OFFLINE=1.
 */
export function resolveDoubanCommand() {
  const override = process.env.DOUBAN_CLI_BIN?.trim()
  if (override) {
    const parts = override.split(/\s+/).filter(Boolean)
    return { binary: parts[0], prefixArgs: parts.slice(1), via: override }
  }

  return {
    binary: 'npx',
    prefixArgs: ['-y', '@marvae24/douban-cli'],
    via: 'npx @marvae24/douban-cli',
  }
}

/**
 * Run the CLI and resolve with parsed JSON from stdout.
 *
 * `signal` lets the caller abort a long paging run; the child is killed so a
 * build never hangs on a stalled request.
 */
export function runDoubanJson(args, options = {}) {
  const { signal, timeoutMs } = options
  const { binary, prefixArgs } = resolveDoubanCommand()

  return new Promise((resolve, reject) => {
    const child = spawn(binary, [...prefixArgs, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      signal,
      timeout: timeoutMs,
      env: process.env,
    })

    let stdout = ''
    let stderr = ''

    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })

    child.on('error', (error) => {
      reject(
        new DoubanCliError(
          error.name === 'AbortError'
            ? 'douban command aborted'
            : `无法运行 douban CLI：${error.message}`,
          { code: 'SPAWN_FAILED' }
        )
      )
    })

    child.on('close', (exitCode) => {
      if (exitCode === 0) {
        // `douban export -o file` prints a human summary ("✅ 已导出 …") to
        // stdout instead of JSON, and only `--json` commands emit a payload.
        // A non-JSON success line is therefore expected, not an error.
        resolve({
          data: parseJsonIfPossible(stdout),
          stdout: stdout.trim(),
          warnings: collectWarnings(stderr),
          stderr,
        })
        return
      }

      const payload = parseErrorPayload(stderr)
      const code = payload?.code ?? 'EXIT_' + String(exitCode)
      const message =
        payload?.message || stderr.trim() || `douban exited with ${exitCode}`
      reject(
        new DoubanCliError(message, {
          code,
          retryable: isThrottled(code, message),
        })
      )
    })
  })
}

/**
 * Parse stdout as JSON when it is JSON.
 *
 * Returns null for a human-readable success line, so callers can fall back to
 * the file the command wrote with `-o`.
 */
function parseJsonIfPossible(stdout) {
  const text = (stdout || '').trim()
  if (!text) return null
  if (!text.startsWith('{') && !text.startsWith('[')) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** `⚠️` lines mean the CLI returned incomplete results. */
export function collectWarnings(stderr) {
  return (stderr || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('⚠️') || line.startsWith('⚠'))
    .map((line) => line.replace(/^⚠️?\s*/u, '').trim())
    .filter(Boolean)
}
