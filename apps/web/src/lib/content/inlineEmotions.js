/**
 * Inline emotion (表情包) support for article Markdown.
 *
 * The packs come from the same `public/emotions/owo.json` the Twikoo comment
 * box uses, so a sticker used in a comment and the same sticker used in an
 * article stay visually identical. Only the `image` packs qualify for inline
 * use: `emoji` entries are plain characters authors can type directly, and
 * `emoticon` entries are text kaomoji.
 *
 * This module is deliberately plain `.js` (with a sibling `.d.ts`) so the Vite
 * config, the RSS generator and the browser all run the exact same code, and a
 * token therefore renders identically in the article and in the feed.
 */

/**
 * Pack groups authors may reference inline, in documentation order.
 * @type {readonly string[]}
 */
export const INLINE_EMOTION_GROUPS = [
  'Bilibili',
  'alu',
  'Heybox',
  'weisuomeng',
  '罗小黑',
]

/**
 * Matches `:pack/name:` tokens.
 *
 * The `/` between pack and name is what keeps ordinary prose safe: times such
 * as `12:26:00`, ratios such as `16:9`, npm scopes such as `@scope/pkg` and
 * URLs (`://` never has an alphanumeric straight after the colon) all fail to
 * match, while every real pack name and sticker name does match.
 */
const INLINE_EMOTION_PATTERN = /:([A-Za-z0-9\u4e00-\u9fa5_-]+)\/([A-Za-z0-9\u4e00-\u9fa5_-]+):/g

/** Upper bound on a single token, so a stray colon cannot scan a whole file. */
const MAX_TOKEN_LENGTH = 120

const COLON = 0x3a
const NEWLINE = 0x0a

/** Extracts the URL from an OwO entry whose `icon` is an `<img>` string. */
function extractIconUrl(icon) {
  if (typeof icon !== 'string') return null
  const match = /<img[^>]+src\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(icon)
  const url = match ? match[1] || match[2] : null
  if (!url) return null
  // Only remote http(s) sources are supported. Anything else (a relative path,
  // a `data:` URI) is skipped rather than injected into article HTML.
  return /^https?:\/\//i.test(url) ? url : null
}

/**
 * Builds the `pack/name` → sticker lookup used by the Markdown plugin.
 *
 * @param {Record<string, { type?: string, container?: Array<{ icon?: string, text?: string }> }>} packs
 * @returns {Map<string, { pack: string, name: string, url: string }>}
 */
export function buildInlineEmotionIndex(packs) {
  const index = new Map()

  for (const pack of INLINE_EMOTION_GROUPS) {
    const group = packs?.[pack]
    if (!group || group.type !== 'image' || !Array.isArray(group.container)) {
      continue
    }

    for (const item of group.container) {
      const name = typeof item?.text === 'string' ? item.text.trim() : ''
      const url = extractIconUrl(item?.icon)
      if (!name || !url) continue
      index.set(`${pack}/${name}`, { pack, name, url })
    }
  }

  return index
}

/** Escapes a value for use inside a double-quoted HTML attribute. */
function escapeAttribute(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/**
 * Renders the sticker as inline HTML rather than Markdown image syntax.
 *
 * That distinction is deliberate: the article renderer wraps every Markdown
 * image in a `<figure>` and makes it a click-to-zoom block, which would turn a
 * 24px sticker into a full-width photo. `no-zoom` opts out of the lightbox and
 * `article-inline-emotion` carries the compact inline styling.
 */
function renderInlineEmotion({ pack, name, url }) {
  const alt = escapeAttribute(`${pack} ${name}`)
  return (
    `<img class="article-inline-emotion no-zoom" src="${escapeAttribute(url)}" ` +
    `alt="${alt}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
  )
}

/**
 * markdown-it plugin: turns `:pack/name:` into an inline sticker.
 *
 * Registered before `text`, because `:` is a terminator character that would
 * otherwise be swallowed by the plain-text rule. Fenced code and inline code
 * never reach this rule, so examples of the syntax stay literal.
 *
 * Unknown tokens are left as written — a typo shows up in the article instead
 * of silently deleting the author's text.
 *
 * @param {import('markdown-it').default} md
 * @param {Map<string, { pack: string, name: string, url: string }>} index
 */
export function markdownItInlineEmotions(md, index) {
  if (!index || index.size === 0) return

  md.inline.ruler.before('text', 'inline_emotion', (state, silent) => {
    const start = state.pos
    if (state.src.charCodeAt(start) !== COLON) return false

    const maxEnd = Math.min(state.posMax, start + MAX_TOKEN_LENGTH)
    let end = -1

    for (let cursor = start + 1; cursor < maxEnd; cursor += 1) {
      const code = state.src.charCodeAt(cursor)
      if (code === NEWLINE) return false
      if (code === COLON) {
        end = cursor
        break
      }
    }

    if (end === -1) return false

    const key = state.src.slice(start + 1, end)
    if (!/^[A-Za-z0-9\u4e00-\u9fa5_-]+\/[A-Za-z0-9\u4e00-\u9fa5_-]+$/.test(key)) {
      return false
    }

    const emotion = index.get(key)
    if (!emotion) return false

    if (!silent) {
      const token = state.push('html_inline', '', 0)
      token.content = renderInlineEmotion(emotion)
    }

    state.pos = end + 1
    return true
  })
}

/**
 * Removes `:pack/name:` tokens from free text, so a sticker does not inflate
 * word counts or leak into search indexes as a fake word.
 *
 * @param {string} text
 * @returns {string}
 */
export function stripInlineEmotionTokens(text) {
  if (!text) return text
  return text.replace(INLINE_EMOTION_PATTERN, ' ')
}
