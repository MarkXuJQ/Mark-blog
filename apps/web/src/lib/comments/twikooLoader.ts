import { escapeHtml } from '@/lib/escapeHtml'

/** Fired when the mounted Twikoo widget's visible comment set changes. */
export const TWIKOO_COMMENTS_CHANGED_EVENT = 'blog:twikoo-comments-changed'

/** Payload Twikoo 2 passes to `onSubmit` right before COMMENT_SUBMIT. */
export interface TwikooCommentPayload {
  nick: string
  mail: string
  link: string
  ua: string
  url: string
  href: string
  title: string
  /** Rendered HTML sent to the backend. */
  comment: string
  /** Raw markdown kept by the backend. */
  markdown: string
  pid?: string
  rid?: string
}

export interface TwikooApi {
  init: (options: {
    envId: string
    el: string
    path?: string
    /** Twikoo UI language, e.g. 'zh-cn' | 'en-us'. */
    lang?: string
    /**
     * Base URL for Twikoo 2's lazily imported `locales/<lang>.js` shards.
     * Defaults to the directory the bundle was loaded from.
     */
    localeBaseUrl?: string
    /** OwO emotion-pack JSON URL; replaces Twikoo's default pack. */
    EMOTION_CDN?: string
    onCommentLoaded?: () => void
    /** Called with the mutable payload just before the comment is sent. */
    onSubmit?: (comment: TwikooCommentPayload) => void | Promise<void>
  }) => Promise<void> | void
  getCommentsCount: (options: {
    envId: string
    urls: string[]
    includeReply?: boolean
  }) => Promise<Array<{ url: string; count: number }>>
  getRecentComments?: (options: {
    envId: string
    urls?: string[]
    includeReply?: boolean
    pageSize?: number
  }) => Promise<TwikooRecentComment[]>
}

export interface TwikooRecentComment {
  id: string
  url: string
  nick: string
  created: number
  commentText?: string
  /** HTML of the comment; used to recover inline-annotation markers. */
  comment?: string
  link?: string
  mailMd5?: string
  avatar?: string
  relativeTime?: string
}

declare global {
  interface Window {
    twikoo?: unknown
  }
}

/**
 * Twikoo 2 ships its CSS inside the JS bundle and lazily imports the UI strings
 * from `locales/<lang>.js` relative to the script URL, so the CDN path must keep
 * the `dist/locales/` directory reachable. jsDelivr serves those shards with
 * `Access-Control-Allow-Origin: *`, which the mirror does not for dynamic
 * imports. Bump `TWIKOO_VERSION` together with the cloud function.
 */
const TWIKOO_VERSION = '2.0.17'
const TWIKOO_SCRIPT_ID = 'twikoo-script'
const TWIKOO_SCRIPT_SRC = `https://cdn.jsdelivr.net/npm/twikoo@${TWIKOO_VERSION}/dist/twikoo.min.js`

/**
 * Directory Twikoo 2 resolves its lazily imported `locales/<lang>.js` shards
 * against (`<base>/locales/zh-cn.js`).
 */
export const TWIKOO_LOCALE_BASE_URL =
  'https://cdn.jsdelivr.net/npm/twikoo@' + TWIKOO_VERSION + '/dist'

let twikooLoadPromise: Promise<void> | null = null

export function getTwikooApi(): TwikooApi | null {
  if (typeof window === 'undefined') return null
  const candidate = window.twikoo
  if (
    candidate &&
    typeof candidate === 'object' &&
    typeof (candidate as TwikooApi).init === 'function' &&
    typeof (candidate as TwikooApi).getCommentsCount === 'function'
  ) {
    return candidate as TwikooApi
  }
  return null
}

export interface EmotionPack {
  [group: string]: { type: string; container: Array<Record<string, string>> }
}

let emotionPackPromise: Promise<EmotionPack | null> | null = null

/**
 * Fetch and validate an OwO emotion pack.
 *
 * Static hosts often answer a missing path with the SPA's index.html (HTTP 200
 * with HTML), which would silently render an empty picker. So we verify the
 * payload really is a pack before handing it to Twikoo.
 */
export function loadEmotionPack(url: string): Promise<EmotionPack | null> {
  if (emotionPackPromise) return emotionPackPromise

  emotionPackPromise = (async () => {
    try {
      const res = await fetch(url, { credentials: 'omit' })
      if (!res.ok) return null
      return validateEmotionPack(await res.json())
    } catch {
      return null
    }
  })()

  return emotionPackPromise
}

function validateEmotionPack(data: unknown): EmotionPack | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null

  const groups = Object.values(
    data as Record<string, { type?: unknown; container?: unknown }>
  )
  if (!groups.length) return null

  const valid = groups.every(
    (g) =>
      g &&
      typeof g === 'object' &&
      typeof g.type === 'string' &&
      Array.isArray(g.container) &&
      g.container.length > 0
  )
  return valid ? (data as EmotionPack) : null
}

let packFetchPatched = false

/**
 * Deterministically swap Twikoo's emotion pack.
 *
 * Twikoo fetches the pack from `config.EMOTION_CDN` (or its built-in default).
 * Racing that by patching `config` and calling `initOwo()` again is inherently
 * flaky: Twikoo replaces the whole config object when its asynchronous
 * GET_CONFIG arrives, and mounted-order varies between loads.
 *
 * Instead we intercept the request at its source: any request for an OwO JSON
 * gets answered with our validated pack. That makes the result identical on
 * every load, regardless of config timing, and leaves the admin's own
 * EMOTION_CDN untouched (we only stand in when it is unset).
 *
 * The patch is installed synchronously and the pack is fetched in parallel: the
 * comments themselves never wait for it, only Twikoo's own pack request does
 * (and it falls back to the network if the pack could not be loaded).
 *
 * Twikoo 1.x used a raw XMLHttpRequest, 2.x switched to `fetch`; both are hooked
 * so a cache holding either bundle keeps working.
 */
export function installEmotionPackInterceptor(emotionCdn: string): boolean {
  if (typeof window === 'undefined' || packFetchPatched) return false

  packFetchPatched = true
  // Resolves to the serialized pack, or null when it is unavailable.
  const packPromise = loadEmotionPack(emotionCdn).then((pack) =>
    pack ? JSON.stringify(pack) : null
  )

  const isEmotionPackUrl = (url: string) => {
    const isPackRequest =
      /(?:^|\/)(?:owo|emotions?)(?:[\w.-]*)\.json(?:\?|$)/i.test(url) ||
      /owo\.json/i.test(url)
    // Only answer for Twikoo's default pack. If the site configured its own
    // EMOTION_CDN, that URL is not the default one and is left alone.
    const isDefaultPack =
      /owo\.imaegoo\.com/i.test(url) || /\/emotions\/owo\.json/i.test(url)
    return isPackRequest && isDefaultPack
  }

  const originalFetch = window.fetch
  window.fetch = function (
    this: Window,
    input: RequestInfo | URL,
    init?: RequestInit
  ) {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url

    if (isEmotionPackUrl(rawUrl)) {
      // Serve our pack if we have it; otherwise let the request through.
      return packPromise.then((packJson) =>
        packJson
          ? new Response(packJson, {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            })
          : originalFetch.call(window, input, init)
      )
    }

    return originalFetch.call(window, input, init)
  } as typeof window.fetch

  if (typeof XMLHttpRequest === 'undefined') return true

  const originalOpen = XMLHttpRequest.prototype.open
  const originalSend = XMLHttpRequest.prototype.send

  // Remember the URL each request was opened with so send() can inspect it.
  const urlByXhr = new WeakMap<XMLHttpRequest, string>()

  XMLHttpRequest.prototype.open = function (
    this: XMLHttpRequest,
    _method: string,
    url: string | URL
  ) {
    urlByXhr.set(this, String(url))
    // eslint-disable-next-line prefer-rest-params
    return originalOpen.apply(this, arguments as never)
  } as typeof XMLHttpRequest.prototype.open

  XMLHttpRequest.prototype.send = function (
    this: XMLHttpRequest,
    ...args: unknown[]
  ) {
    const url = urlByXhr.get(this) ?? ''

    if (isEmotionPackUrl(url)) {
      const xhr = this as XMLHttpRequest
      void packPromise.then((packJson) => {
        // Without a pack, fall through to the real request.
        if (!packJson) {
          originalSend.apply(xhr, args as never)
          return
        }
        // Serve our pack without touching the network.
        for (const [key, value] of [
          ['readyState', 4],
          ['status', 200],
          ['responseText', packJson],
          ['response', packJson],
        ] as const) {
          Object.defineProperty(xhr, key, { value, configurable: true })
        }
        xhr.dispatchEvent(new Event('readystatechange'))
        xhr.dispatchEvent(new Event('load'))
        xhr.dispatchEvent(new Event('loadend'))
      })
      return
    }

    return originalSend.apply(this, args as never)
  } as typeof XMLHttpRequest.prototype.send

  return true
}

let prismThemeGuardInstalled = false

/**
 * Stop Twikoo's global Prism theme from restyling the host page.
 *
 * Twikoo 2 loads its code-highlight theme by appending a plain
 * `<link rel="stylesheet" href=".../themes/prism[-theme].min.css">` into
 * `#twikoo` / `.twikoo` / `<body>`. A stylesheet is global regardless of where
 * its link lives, and every Prism theme uses unscoped selectors such as
 * `pre[class*="language-"]`, `code[class*="language-"]` and `.token.*`.
 * The result is that the comment widget silently recolors, pads and borders
 * every other code block on the page.
 *
 * The site's own code frames and the comment code blocks now carry their own
 * scoped token rules (article.css / Comments.tsx), so all we have to do is
 * drop Twikoo's link whenever it appears. Twikoo re-appends it on each new
 * highlight pass (it caches the detached link), hence the observer.
 */
export function installTwikooStyleGuard(): void {
  if (typeof window === 'undefined' || prismThemeGuardInstalled) return
  prismThemeGuardInstalled = true

  const isTwikooPrismTheme = (node: Element): node is HTMLLinkElement =>
    node instanceof HTMLLinkElement &&
    node.relList.contains('stylesheet') &&
    /\/themes\/prism(?:-[\w-]+)?\.min\.css/i.test(node.href)

  const prune = (root: ParentNode) => {
    if (root instanceof Element && isTwikooPrismTheme(root)) {
      root.remove()
      return
    }
    root
      .querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"]')
      .forEach((link) => {
        if (isTwikooPrismTheme(link)) link.remove()
      })
  }

  prune(document)

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof Element) prune(node)
      }
    }
  })
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  })
}

function waitForTwikooReady() {
  return new Promise<void>((resolve, reject) => {
    let attempts = 0
    const maxAttempts = 80

    const check = () => {
      if (getTwikooApi()) {
        resolve()
        return
      }

      attempts += 1
      if (attempts >= maxAttempts) {
        reject(
          new Error('Twikoo script loaded but window.twikoo is unavailable')
        )
        return
      }

      window.setTimeout(check, 50)
    }

    check()
  })
}

export function loadTwikooScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.resolve()
  }

  if (getTwikooApi()) {
    return Promise.resolve()
  }

  if (twikooLoadPromise) {
    return twikooLoadPromise
  }

  twikooLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById(
      TWIKOO_SCRIPT_ID
    ) as HTMLScriptElement | null

    const handleReady = () => {
      void waitForTwikooReady().then(resolve).catch(reject)
    }

    const handleError = () => {
      twikooLoadPromise = null
      reject(new Error('Failed to load Twikoo script'))
    }

    if (existing) {
      if (getTwikooApi()) {
        resolve()
        return
      }

      if (existing.getAttribute('data-loaded') === 'true') {
        handleReady()
        return
      }

      existing.addEventListener('load', handleReady, { once: true })
      existing.addEventListener('error', handleError, { once: true })
      return
    }

    const script = document.createElement('script')
    script.src = TWIKOO_SCRIPT_SRC
    script.async = true
    script.id = TWIKOO_SCRIPT_ID
    script.crossOrigin = 'anonymous'
    script.addEventListener(
      'load',
      () => {
        script.setAttribute('data-loaded', 'true')
        handleReady()
      },
      { once: true }
    )
    script.addEventListener('error', handleError, { once: true })
    document.body.appendChild(script)
  })

  return twikooLoadPromise
}

export function preloadTwikooScript() {
  void loadTwikooScript().catch(() => {
    // Swallow preload failures and retry on actual mount.
  })
}

export const TWIKOO_ENV_ID_FALLBACK = 'https://comments.markxu.icu/api/twikoo'

/** Resolved Twikoo env id (a CloudBase id or a self-hosted function URL). */
export function getTwikooEnvId(): string {
  return import.meta.env.VITE_TWIKOO_ENV_ID || TWIKOO_ENV_ID_FALLBACK
}

export interface TwikooCommentRecord {
  id: string
  nick: string
  link?: string
  /** Twikoo's resolved avatar URL, when the visitor has a real one. */
  avatar?: string
  /** MD5 of the visitor's email, used for generated avatars. */
  mailMd5?: string
  /** Rendered comment HTML. */
  comment: string
  created: number
  replies?: TwikooCommentRecord[]
  /** Present on replies: the top-level comment this thread belongs to. */
  pid?: string
  /** Present on replies: the comment being replied to directly. */
  rid?: string
  /** Nickname shown in Twikoo's own "回复 @user" prefix. */
  ruser?: string
  /** True when the current visitor's token owns this comment. */
  isOwner?: boolean
}

export interface TwikooConfig {
  /** Twikoo returns a boolean, but self-hosted builds may serialize it. */
  IS_ADMIN?: boolean | string
  VERSION?: string
  [key: string]: unknown
}

/** The key Twikoo's own client stores the visitor's anonymous identity under. */
const TWIKOO_ACCESS_TOKEN_KEY = 'twikoo-access-token'

/** Read the anonymous identity token Twikoo's own client would send. */
export function getTwikooAccessToken(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(TWIKOO_ACCESS_TOKEN_KEY)
  } catch {
    // Private browsing can block storage; the request still goes out tokenless.
    return null
  }
}

function saveTwikooAccessToken(token: string): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(TWIKOO_ACCESS_TOKEN_KEY, token)
  } catch {
    // Storage can be blocked; the in-flight request itself is unaffected.
  }
}

/**
 * Keep the identity the backend hands back for a tokenless request.
 *
 * Twikoo mints a random `accessToken` for any request that arrives without one
 * and echoes it in the response body; its own client stores that value on every
 * call. The direct fetches in this module bypass the client, so a visitor whose
 * first interaction is one of them (say the annotation composer, while the
 * bottom widget has not mounted yet) used to drop the token: the comment was
 * stored against a `uid` that visitor could never present again, so their own
 * pending-review comment stayed invisible to them and could not be deleted.
 *
 * @param response Parsed backend response.
 * @param sentToken The token this request carried, if any.
 */
function rememberTwikooAccessToken(
  response: unknown,
  sentToken: string | null
): void {
  if (!response || typeof response !== 'object') return
  const { accessToken, result } = response as {
    accessToken?: unknown
    result?: { accessToken?: unknown }
  }
  const token = accessToken ?? result?.accessToken
  if (typeof token !== 'string' || !token) return
  // Never clobber a newer identity (e.g. an admin login) with a token minted
  // from a request that raced ahead of it — the visitor would lose ownership of
  // whatever was just posted under the newer one.
  const current = getTwikooAccessToken()
  if (current && current !== sentToken) return
  saveTwikooAccessToken(token)
}

let accessTokenRequest: Promise<void> | null = null

/**
 * Make sure the visitor has an identity token before talking to the backend.
 *
 * Twikoo signs a NEW identity for every tokenless request. Several callers can
 * start at once (the widget's config read, the annotation panel's comment
 * read), and whoever landed last would win the localStorage slot — so a
 * comment could be submitted under one identity and then be orphaned by
 * another. Single-flight this so every caller shares one token.
 */
async function ensureTwikooAccessToken(envId: string): Promise<void> {
  if (getTwikooAccessToken()) return
  if (accessTokenRequest) return accessTokenRequest
  accessTokenRequest = (async () => {
    try {
      const response = await fetch(envId, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'GET_CONFIG', envId }),
        credentials: 'omit',
      })
      if (!response.ok) return
      rememberTwikooAccessToken(await response.json(), null)
    } catch {
      // Best effort: the caller degrades to a tokenless request.
    } finally {
      accessTokenRequest = null
    }
  })()
  return accessTokenRequest
}

/** Read Twikoo's own config (e.g. whether this visitor is logged in as admin). */
export async function getTwikooConfig(): Promise<TwikooConfig> {
  const envId = getTwikooEnvId()
  if (!/^https?:\/\//i.test(envId) || typeof window === 'undefined') return {}
  try {
    // Sign in first: a tokenless GET_CONFIG would otherwise mint a competing
    // identity and race the caller's own reads and writes.
    await ensureTwikooAccessToken(envId)
    const sentToken = getTwikooAccessToken()
    const response = await fetch(envId, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Send the visitor's token so the backend reuses that identity instead of
      // signing a fresh one (which also makes `IS_ADMIN` answer truthfully).
      body: JSON.stringify({
        event: 'GET_CONFIG',
        envId,
        accessToken: sentToken,
      }),
      credentials: 'omit',
    })
    if (!response.ok) return {}
    const raw = (await response.json()) as {
      config?: TwikooConfig
      result?: { config?: TwikooConfig }
    }
    rememberTwikooAccessToken(raw, sentToken)
    return raw.result?.config ?? raw.config ?? {}
  } catch {
    return {}
  }
}

/** Delete one of the current visitor's own comments via Twikoo. */
export async function deleteTwikooComment(id: string): Promise<void> {
  const envId = getTwikooEnvId()
  if (!/^https?:\/\//i.test(envId) || typeof window === 'undefined') return
  // A token-less request would let the backend sign a fresh identity, whose
  // ownership check can never match this comment.
  const token = getTwikooAccessToken()
  const response = await fetch(envId, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      event: 'COMMENT_DELETE_FOR_USER',
      envId,
      accessToken: token,
      id,
    }),
    credentials: 'omit',
  })
  if (!response.ok) throw new Error(`删除失败（${response.status}）`)
  const raw = (await response.json()) as {
    code?: number
    message?: string
    result?: { code?: number; message?: string }
  }
  const result = raw.result ?? raw
  if (result.code) throw new Error(result.message || '删除失败')
}

export interface TwikooUserMeta {
  nick: string
  mail: string
  link: string
}

/** Twikoo stores the commenter's identity in localStorage under `twikoo`. */
export function getTwikooUserMeta(): TwikooUserMeta {
  const empty = { nick: '', mail: '', link: '' }
  if (typeof window === 'undefined') return empty
  try {
    const raw = window.localStorage.getItem('twikoo')
    if (!raw) return empty
    const parsed = JSON.parse(raw) as Partial<TwikooUserMeta>
    return {
      nick: typeof parsed.nick === 'string' ? parsed.nick : '',
      mail: typeof parsed.mail === 'string' ? parsed.mail : '',
      link: typeof parsed.link === 'string' ? parsed.link : '',
    }
  } catch {
    return empty
  }
}

export function saveTwikooUserMeta(meta: TwikooUserMeta): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem('twikoo', JSON.stringify(meta))
  } catch {
    // Private browsing can block storage; the comment still gets submitted.
  }
}

/**
 * Post a comment straight to Twikoo's own backend.
 *
 * Twikoo 2 keeps ONE Vue app globally — calling `init()` a second time
 * unmounts the bottom comment widget. The side panel therefore uses this
 * lightweight submit path instead, so both comment areas stay on screen.
 */
export async function submitCommentToPath(
  path: string,
  input: {
    nick: string
    mail: string
    link: string
    /** Raw markdown (kept by Twikoo for later editing). */
    markdown: string
    /** Rendered HTML shown in the comment list. */
    comment: string
  }
): Promise<void> {
  const envId = getTwikooEnvId()
  if (!/^https?:\/\//i.test(envId) || typeof window === 'undefined') {
    throw new Error('Inline comments require a self-hosted Twikoo endpoint')
  }
  // Reuse the visitor's existing identity, and keep whatever the backend hands
  // back when there was none yet: Twikoo stores a comment under the request's
  // `accessToken`, so dropping it would orphan a pending-review comment from
  // the very visitor who wrote it.
  await ensureTwikooAccessToken(envId)
  const sentToken = getTwikooAccessToken()
  const response = await fetch(envId, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      event: 'COMMENT_SUBMIT',
      envId,
      accessToken: sentToken,
      url: path,
      href: window.location.href,
      title: document.title,
      nick: input.nick,
      mail: input.mail,
      link: input.link,
      ua: window.navigator.userAgent,
      markdown: input.markdown,
      comment: input.comment,
      pid: '',
      rid: '',
    }),
    credentials: 'omit',
  })
  if (!response.ok) throw new Error(`提交失败（${response.status}）`)
  const raw = (await response.json()) as {
    code?: number
    message?: string
    result?: { code?: number; message?: string; id?: string }
    id?: string
  }
  const result = raw.result ?? raw
  if (result.code) throw new Error(result.message || '评论提交失败')
  rememberTwikooAccessToken(raw, sentToken)
}

/**
 * Minimal renderer for the side composer. Markdown other than OwO-style
 * images stays literal text; Twikoo renders the real markdown in the bottom
 * widget. Only http(s) image URLs are emitted, so the generated HTML cannot
 * smuggle in markup or script URLs.
 */
export function renderCommentHtml(markdown: string): string {
  const lines = markdown.split(/\r?\n/)
  return lines
    .filter((line) => line.trim().length > 0)
    .map((line) => `<p>${renderInlineMarkdown(line)}</p>`)
    .join('')
}

function renderInlineMarkdown(line: string): string {
  const imagePattern = /!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g
  let html = ''
  let cursor = 0
  let match: RegExpExecArray | null
  while ((match = imagePattern.exec(line))) {
    html += escapeHtml(line.slice(cursor, match.index))
    html += `<img class="tk-owo-emotion" src="${escapeHtml(
      match[2]
    )}" alt="${escapeHtml(match[1])}" />`
    cursor = match.index + match[0].length
  }
  return html + escapeHtml(line.slice(cursor))
}

/**
 * Read comments for ONE path.
 *
 * Twikoo's public `getRecentComments` ignores its `urls` option (2.x sends only
 * pageSize to the backend), so it cannot answer "what was written on this
 * article?". This is the same `COMMENT_GET` event Twikoo's own widget uses,
 * sent directly to the configured self-hosted endpoint. No extra backend.
 */
export async function getTwikooCommentsByPath(
  path: string
): Promise<TwikooCommentRecord[]> {
  const envId = getTwikooEnvId()
  // CloudBase env ids need the SDK; this site uses a self-hosted HTTP function.
  if (!/^https?:\/\//i.test(envId) || typeof window === 'undefined') return []
  // Reading comments works anonymously, but a token-less request makes the
  // backend mint a NEW identity and echo it back. Sign in first, so the caller's
  // own pending-review comments stay attributed to the same visitor.
  await ensureTwikooAccessToken(envId)
  const token = getTwikooAccessToken()
  const response = await fetch(envId, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      event: 'COMMENT_GET',
      url: path,
      page: 1,
      per: 100,
      sort: 'latest',
      envId,
      accessToken: token,
    }),
    credentials: 'omit',
  })
  if (!response.ok)
    throw new Error(`Twikoo COMMENT_GET failed: ${response.status}`)
  const raw = (await response.json()) as {
    code?: number
    data?: TwikooCommentRecord[]
    result?: { code?: number; data?: TwikooCommentRecord[] }
  }
  rememberTwikooAccessToken(raw, token)
  const result = raw.result ?? raw
  if (result.code) throw new Error('Twikoo COMMENT_GET returned an error')
  const comments = Array.isArray(result.data) ? result.data : []
  return comments.flatMap((comment) => [
    comment,
    ...(Array.isArray(comment.replies) ? comment.replies : []),
  ])
}

let backendWarmedFor: string | null = null

/**
 * Poke the (usually serverless) Twikoo backend once the page is idle.
 *
 * A cold Twikoo function takes ~1.5-2s to answer the first `GET_CONFIG`; warming
 * it while the reader is still up in the article means the real request lands on
 * a hot instance and the comment list appears almost immediately.
 */
export function warmTwikooBackend(envId: string) {
  if (typeof window === 'undefined') return
  if (!/^https?:\/\//i.test(envId)) return // CloudBase ids cannot be prefetched
  if (backendWarmedFor === envId) return
  backendWarmedFor = envId

  void fetch(envId, {
    method: 'GET',
    credentials: 'omit',
    cache: 'no-store',
  }).catch(() => {
    // Warming is best-effort; a failure just means the first real call is cold.
  })
}
