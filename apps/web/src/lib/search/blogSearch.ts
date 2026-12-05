import MiniSearch from 'minisearch'
import { escapeHtml } from '@/lib/escapeHtml'
import type { BlogPost } from '@/lib/content/posts'

export type BlogSearchDoc = {
  post: BlogPost
  contentText: string
  haystack: string
}

export type BlogSearchHit = {
  post: BlogPost
  matchIndex: number
  snippetHtml: string
}

export function normalizeQuery(query: string) {
  return query.trim().toLowerCase()
}

export function htmlToText(html: string) {
  if (!html) return ''
  const parser = new DOMParser()
  const doc = parser.parseFromString(html, 'text/html')
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim()
}

export function buildBlogSearchDocs(posts: BlogPost[]): BlogSearchDoc[] {
  return posts.map((post) => {
    const contentText = htmlToText(post.content)
    const tags = post.tags?.join(' ') || ''
    const category = post.category || ''
    const haystack =
      `${post.title} ${post.summary} ${tags} ${category} ${contentText}`
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim()
    return { post, contentText, haystack }
  })
}

export function findAllOccurrences(text: string, query: string, limit = 50) {
  const q = query.toLowerCase()
  const t = text.toLowerCase()
  const indices: number[] = []
  if (!q) return indices

  let from = 0
  while (indices.length < limit) {
    const idx = t.indexOf(q, from)
    if (idx === -1) break
    indices.push(idx)
    from = idx + Math.max(1, q.length)
  }

  return indices
}

export function buildSnippetHtml(
  text: string,
  matchStart: number,
  query: string,
  context = 48
) {
  const q = query
  const start = Math.max(0, matchStart - context)
  const end = Math.min(text.length, matchStart + q.length + context)
  const prefix = text.slice(start, matchStart)
  const match = text.slice(matchStart, matchStart + q.length)
  const suffix = text.slice(matchStart + q.length, end)

  const leftEllipsis = start > 0 ? '…' : ''
  const rightEllipsis = end < text.length ? '…' : ''

  return (
    `${leftEllipsis}${escapeHtml(prefix)}` +
    `<mark class="rounded bg-yellow-200/80 px-0.5 text-slate-900 dark:bg-yellow-300/70">${escapeHtml(
      match
    )}</mark>` +
    `${escapeHtml(suffix)}${rightEllipsis}`
  )
}

/** CJK ranges covered by MiniSearch's word splitter below. */
const CJK_CHAR_RE = /[\u3400-\u9fff]/
const NON_WORD_RE = /[^\p{L}\p{N}]+/u

/**
 * Tokenize a contiguous CJK run into overlapping bigrams plus the final
 * character, so that any substring of a CJK sequence can be recalled by
 * prefix matching, e.g. query "图搜索" hits "图片搜索".
 */
function pushCjkBigrams(tokens: string[], run: string) {
  if (run.length === 1) {
    tokens.push(run)
    return
  }
  for (let i = 0; i < run.length - 1; i++) {
    tokens.push(run.slice(i, i + 2))
  }
  tokens.push(run[run.length - 1])
}

/** Split one lowercased word into latin/alnum tokens and CJK bigrams. */
function tokenizeWord(word: string, tokens: string[]) {
  const parts = word.split(/([\u3400-\u9fff]+)/).filter(Boolean)
  for (const part of parts) {
    if (CJK_CHAR_RE.test(part)) pushCjkBigrams(tokens, part)
    else tokens.push(part)
  }
}

function tokenizeForSearch(text: string): string[] {
  const tokens: string[] = []
  const words = text.toLowerCase().split(NON_WORD_RE)
  for (const word of words) {
    if (word) tokenizeWord(word, tokens)
  }
  return tokens
}

interface SearchableRecord {
  searchId: string
  title: string
  summary: string
  tags: string
  category: string
  haystack: string
}

interface SearchIndexEntry {
  index: MiniSearch<SearchableRecord>
  docsById: Map<string, BlogSearchDoc>
}

const SEARCH_FIELD_BOOST = {
  title: 5,
  summary: 4,
  tags: 3,
  category: 2,
  haystack: 1,
}

/**
 * MiniSearch needs a unique id per document and would re-tokenize every
 * post on each call, so the built index is cached per docs array instead.
 */
const searchIndexCache = new WeakMap<BlogSearchDoc[], SearchIndexEntry>()

function getSearchIndex(docs: BlogSearchDoc[]): SearchIndexEntry {
  const cached = searchIndexCache.get(docs)
  if (cached) return cached

  const index = new MiniSearch<SearchableRecord>({
    idField: 'searchId',
    fields: ['title', 'summary', 'tags', 'category', 'haystack'],
    tokenize: tokenizeForSearch,
    processTerm: (term) => term,
  })

  const docsById = new Map<string, BlogSearchDoc>()
  index.addAll(
    docs.map((doc, i) => {
      const post = doc.post
      // `#i` keeps the id unique even if two posts ever share a slug.
      const searchId = `${post.id}#${i}`
      docsById.set(searchId, doc)
      return {
        searchId,
        title: post.title ?? '',
        summary: post.summary ?? '',
        tags: post.tags?.join(' ') ?? '',
        category: post.category ?? '',
        haystack: doc.haystack,
      }
    })
  )

  const entry: SearchIndexEntry = { index, docsById }
  searchIndexCache.set(docs, entry)
  return entry
}

export function searchBlogDocs(
  docs: BlogSearchDoc[],
  query: string,
  maxHits = 20,
  maxHitsPerPost = 3
): BlogSearchHit[] {
  const q = normalizeQuery(query)
  if (!q) return []

  const { index, docsById } = getSearchIndex(docs)
  const ranked = index.search(q, {
    combineWith: 'OR',
    prefix: true,
    boost: SEARCH_FIELD_BOOST,
  })

  const hits: BlogSearchHit[] = []

  for (const result of ranked) {
    if (hits.length >= maxHits) break

    const doc = docsById.get(String(result.id))
    if (!doc) continue

    // MiniSearch is token based; keep the old exact-substring check so
    // queries spanning token boundaries still land on their literal text.
    if (!doc.haystack.includes(q)) continue

    const occurrences = findAllOccurrences(doc.contentText, q, maxHitsPerPost)
    if (occurrences.length === 0) {
      const inTitle = doc.post.title.toLowerCase().includes(q)
      const inSummary = doc.post.summary?.toLowerCase().includes(q)
      if (!inTitle && !inSummary) continue

      const baseText = inSummary ? doc.post.summary : doc.post.title
      const baseLower = baseText.toLowerCase()
      const idx = baseLower.indexOf(q)
      if (idx < 0) continue
      hits.push({
        post: doc.post,
        matchIndex: 0,
        snippetHtml: buildSnippetHtml(baseText, idx, q, 36),
      })
      continue
    }

    for (let i = 0; i < occurrences.length; i++) {
      hits.push({
        post: doc.post,
        matchIndex: i,
        snippetHtml: buildSnippetHtml(doc.contentText, occurrences[i]!, q),
      })
      if (hits.length >= maxHits) break
    }
  }

  return hits
}
