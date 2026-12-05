/**
 * TMDB lookups for the movie metadata sync.
 *
 * Douban's detail endpoint throttles by IP after roughly 40-50 requests, which
 * makes it a poor primary source for a 900-film library. TMDB has generous
 * limits, returns the same facets (year, genres, runtime, regions) and its
 * token is already part of this project's configuration, so it enriches the
 * bulk of the list while Douban stays the fallback for titles TMDB misses.
 */
import process from 'node:process'

const TMDB_BASE_URL = 'https://api.themoviedb.org/3'

/** TMDB image CDN; the `/w342` segment is swapped for `/w92` on the shelf. */
export const TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p'

export class TmdbAuthError extends Error {
  constructor(message) {
    super(message)
    this.name = 'TmdbAuthError'
  }
}

/** Read the credentials this repo already uses for /api/tmdb. */
export function readTmdbCredentials(env = process.env) {
  const token = (env.TMDB_API_TOKEN || env.VITE_TMDB_API_TOKEN || '')
    .replace(/^Bearer\s+/i, '')
    .trim()
  const apiKey = (env.TMDB_API_KEY || env.VITE_TMDB_API_KEY || '').trim()
  return { token, apiKey }
}

export function hasTmdbCredentials(env = process.env) {
  const { token, apiKey } = readTmdbCredentials(env)
  return Boolean(token || apiKey)
}

async function tmdbFetch(path, params, options = {}) {
  const { token, apiKey } = readTmdbCredentials()
  const search = new URLSearchParams(params)
  const headers = { accept: 'application/json' }

  if (token) headers.Authorization = `Bearer ${token}`
  else if (apiKey) search.set('api_key', apiKey)
  else
    throw new TmdbAuthError(
      'TMDB 凭据缺失：请设置 TMDB_API_TOKEN 或 TMDB_API_KEY'
    )

  const response = await fetch(`${TMDB_BASE_URL}${path}?${search}`, {
    headers,
    signal: options.signal,
  })

  if (response.status === 401 || response.status === 403) {
    throw new TmdbAuthError(`TMDB 拒绝了凭据（HTTP ${response.status}）`)
  }

  if (response.status === 429) {
    const error = new Error('TMDB 限流（HTTP 429）')
    error.code = 'TMDB_RATE_LIMITED'
    throw error
  }

  if (!response.ok) {
    const error = new Error(`TMDB HTTP ${response.status}`)
    error.code = 'TMDB_HTTP_ERROR'
    throw error
  }

  return response.json()
}

/** Strip the `中文名 / Original` split so the query is a single clean title. */
function candidateTitles(movie) {
  const queries = []
  const push = (value) => {
    const text = String(value ?? '').trim()
    if (text && !queries.includes(text)) queries.push(text)
  }

  // Douban titles for series carry the season ("老友记 第一季", "Friends Season
  // 1"), which TMDB's search does not match at all. Each title is therefore
  // offered both as-is and with the season marker stripped.
  // Douban appends all sorts of qualifiers that TMDB does not index: the
  // season, a "Part.2"/"第Nクール" split, or a subtitle after a colon. Each
  // title is offered in progressively simpler forms, most specific first.
  const simplify = (text) =>
    text
      .replace(/\s*第\s*[0-9一二三四五六七八九十]+\s*季\s*$/u, '')
      .replace(/\s*Season\s*\d+\s*$/i, '')
      .replace(/\s*S\d+\s*$/i, '')
      .replace(/\s*Part\.?\s*\d+\s*$/i, '')
      .replace(/\s*第\s*\d+\s*クール\s*$/u, '')
      .replace(/[：:]\s*[^：:]+$/, '')
      .trim()

  for (const part of String(movie.title ?? '').split(' / ')) {
    push(part)
    let current = part
    // Two passes: strip the qualifier, then the subtitle it may have revealed.
    for (let pass = 0; pass < 2; pass += 1) {
      const next = simplify(current)
      if (!next || next === current) break
      push(next)
      current = next
    }
  }
  push(movie.title)
  return queries
}

/**
 * Pick the best result for a query out of one TMDB search response.
 *
 * Returns null unless something plausible matched: TMDB happily returns
 * unrelated films for a partial title, so a fuzzy hit is only accepted when the
 * names contain one another.
 */
function pickResult(results, query) {
  if (!Array.isArray(results) || results.length === 0) return null
  const normalized = query.toLowerCase()

  const exact = results.find((result) => {
    const name = String(result.title ?? result.name ?? '')
      .trim()
      .toLowerCase()
    const original = String(result.original_title ?? result.original_name ?? '')
      .trim()
      .toLowerCase()
    return name === normalized || original === normalized
  })
  if (exact) return exact

  // A substring hit is not good enough on its own: "老友记" appears inside
  // unrelated titles like "古宅老友记：巴顿庄园鬼上身". Accept a fuzzy match
  // only when the two names are equal after trimming a bracketed suffix, or
  // when the candidate is a leading run of the query.
  const loose = (value) =>
    String(value ?? '')
      .toLowerCase()
      .replace(/[（(【[].*?[）)】\]]/g, '')
      .replace(/[：:].*$/, '')
      .replace(/\s+/g, '')
      .trim()

  // Also compare against the original titles without the localisation prefix
  // stripped, so "Star Wars: Episode V - The Empire Strikes Back" can still
  // match the entry TMDB labels "The Empire Strikes Back".
  const target = loose(query)
  const rawTarget = String(query ?? '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .trim()

  return (
    results.find((result) => {
      const names = [
        result.title,
        result.original_title,
        result.name,
        result.original_name,
      ]
      return names.some((name) => {
        const candidate = loose(name)
        const rawCandidate = String(name ?? '')
          .toLowerCase()
          .replace(/\s+/g, '')
          .trim()
        if (!candidate) return false
        if (
          candidate === target ||
          target.startsWith(candidate) ||
          candidate.startsWith(target) ||
          rawTarget.includes(rawCandidate) ||
          rawCandidate.includes(rawTarget)
        ) {
          return true
        }
        return false
      })
    }) ?? null
  )
}

/**
 * Search one TMDB catalogue (`movie` or `tv`) for a set of candidate titles.
 *
 * All candidates are tried and the best-scoring match wins, rather than the
 * first hit. Simplifying a title is necessary (TMDB has no "星球大战2"), but a
 * simplified query can match the wrong entry — "星球大战2" resolves to Episode
 * II, not the Episode V the row actually names. Scoring by how much of the
 * original title survives keeps the specific match ahead.
 */
async function searchCatalogue(kind, queries, options) {
  const language = options.language ?? 'zh-CN'
  let best = null

  for (const query of queries) {
    const data = await tmdbFetch(
      `/search/${kind}`,
      { query, language, include_adult: 'false' },
      options
    )
    const match = pickResult(data?.results, query)
    if (!match?.id) continue

    const score = scoreMatch(match, query, queries[0])
    if (!best || score > best.score) {
      best = { id: match.id, match, kind, score }
    }
  }

  return best ? { id: best.id, match: best.match, kind } : null
}

/**
 * How much a match looks like the row's real title.
 *
 * Longer queries are more specific, and a candidate that shares a leading run
 * with the original title is likelier to be the same work than one that only
 * matched a shortened form.
 */
function scoreMatch(match, query, originalQuery) {
  const names = [
    match.title,
    match.name,
    match.original_title,
    match.original_name,
  ]
    .map((value) => String(value ?? '').trim())
    .filter(Boolean)

  let score = query.length

  // Prefer a shared prefix with the title as written on Douban.
  const head = String(originalQuery ?? '').slice(0, 6)
  if (head && names.some((name) => name.startsWith(head))) score += 20

  // A subtitle-ish extra ("幕后特辑", "The House That Dragons Built") usually
  // marks a companion documentary rather than the work itself.
  const SUFFIX_NOISE = /幕后|特辑|花絮|制作|纪录片|Behind the Scenes|Making of/i
  if (names.some((name) => SUFFIX_NOISE.test(name))) score -= 15

  return score
}

/**
 * Resolve one CSV row to a TMDB record and its facets.
 *
 * Films are tried first, then series: Douban files TV like 《老友记》 and
 * 《生活大爆炸》 in the same 看过 list, and those never resolve against
 * /search/movie no matter how many times they are retried.
 */
export async function enrichWithTmdb(movie, options = {}) {
  const language = options.language ?? 'zh-CN'
  const queries = candidateTitles(movie)

  // Titles carrying a season marker are series, so try the TV catalogue first;
  // otherwise a loose film match can shadow the real show.
  const looksLikeSeries =
    /第\s*[0-9一二三四五六七八九十]+\s*季|Season\s*\d+|S\d+\b/i.test(
      String(movie.title ?? '')
    )
  const found = looksLikeSeries
    ? ((await searchCatalogue('tv', queries, options)) ??
      (await searchCatalogue('movie', queries, options)))
    : ((await searchCatalogue('movie', queries, options)) ??
      (await searchCatalogue('tv', queries, options)))

  if (!found) return null

  const { id, match, kind } = found

  // Guard against the classic TMDB failure: a broad title like "Star Wars"
  // resolves to an unrelated or unreleased film. A release year far in the
  // future, or long before the author could have watched it, means the match is
  // wrong — better to return null and let Douban answer than to publish a bogus
  // decade.
  const firstAir = String(match.release_date ?? match.first_air_date ?? '')
  const releaseYear = Number(firstAir.slice(0, 4))
  const watchYear = Number(String(movie.watchDate ?? '').slice(0, 4))
  if (
    Number.isFinite(releaseYear) &&
    releaseYear > 0 &&
    (releaseYear > new Date().getFullYear() + 1 ||
      (Number.isFinite(watchYear) && watchYear > 0 && releaseYear > watchYear))
  ) {
    return null
  }

  // credits comes along on the same request, so directors and cast cost nothing
  // extra; `popularity` on each person lets the stats page rank recurring
  // collaborators while ignoring one-off cameos.
  const detail = await tmdbFetch(
    `/${kind}/${id}`,
    { language, append_to_response: 'credits' },
    options
  )

  const isTv = kind === 'tv'
  const crew = detail?.credits?.crew ?? []
  const cast = detail?.credits?.cast ?? []
  const countries = detail?.production_countries ?? []

  // A series' "runtime" is one episode, and its creators sit in created_by
  // rather than the crew, so both need the TV-specific shape.
  const runtime = isTv
    ? (detail?.episode_run_time ?? []).find((value) => value > 0)
    : detail?.runtime
  const directors = isTv
    ? (detail?.created_by ?? []).map((person) => person.name).filter(Boolean)
    : crew
        .filter((member) => member.job === 'Director')
        .map((member) => member.name)
        .filter(Boolean)

  return {
    source: 'tmdb',
    tmdbId: detail.id ?? id,
    year: Number(String(firstAir).slice(0, 4)) || null,
    type: isTv ? 'tv' : 'movie',
    genres: (detail.genres ?? []).map((genre) => genre.name).filter(Boolean),
    countries: countries
      .map((country) => String(country?.name ?? '').trim())
      .filter(Boolean)
      .map((name) => COUNTRY_NAMES_ZH[name] ?? name),
    languages: (detail.spoken_languages ?? [])
      .map((entry) => entry.name)
      .filter(Boolean),
    directors,
    // Top-billed cast only: the first ten are the leads, the rest is noise.
    actors: cast
      .slice(0, 10)
      .map((member) => member.name)
      .filter(Boolean),
    durationMinutes: Number.isFinite(runtime) && runtime > 0 ? runtime : null,
    rating: '',
    originalTitle: String(detail.original_title ?? detail.original_name ?? ''),
    // w342 is used for the detail view; the shelf requests w92 by swapping the
    // size segment, so one stored URL serves both.
    cover: detail.poster_path
      ? `${TMDB_POSTER_BASE}/w342${detail.poster_path}`
      : '',
  }
}

/** TMDB localizes some countries at the API level but not all. */
const COUNTRY_NAMES_ZH = {
  'United States of America': '美国',
  'United States': '美国',
  'United Kingdom': '英国',
  China: '中国大陆',
  'Hong Kong': '中国香港',
  'Hong Kong SAR China': '中国香港',
  'Macau SAR China': '中国澳门',
  Taiwan: '中国台湾',
  Japan: '日本',
  'South Korea': '韩国',
  France: '法国',
  Germany: '德国',
  Canada: '加拿大',
  Australia: '澳大利亚',
  India: '印度',
  Spain: '西班牙',
  Italy: '意大利',
  'New Zealand': '新西兰',
  Ireland: '爱尔兰',
  Sweden: '瑞典',
  Denmark: '丹麦',
  Norway: '挪威',
  Russia: '俄罗斯',
  Thailand: '泰国',
  Singapore: '新加坡',
  Malaysia: '马来西亚',
  Vietnam: '越南',
  Turkey: '土耳其',
  Mexico: '墨西哥',
  Brazil: '巴西',
  Argentina: '阿根廷',
  Poland: '波兰',
  Belgium: '比利时',
  Netherlands: '荷兰',
  Austria: '奥地利',
  Switzerland: '瑞士',
  Finland: '芬兰',
  Iceland: '冰岛',
  Czechia: '捷克',
  'Czech Republic': '捷克',
  Hungary: '匈牙利',
  Portugal: '葡萄牙',
  Greece: '希腊',
  Israel: '以色列',
  Iran: '伊朗',
  Egypt: '埃及',
  'South Africa': '南非',
  'United Arab Emirates': '阿联酋',
  Indonesia: '印度尼西亚',
  Philippines: '菲律宾',
  Ukraine: '乌克兰',
  Romania: '罗马尼亚',
  Chile: '智利',
  Colombia: '哥伦比亚',
  Peru: '秘鲁',
}
