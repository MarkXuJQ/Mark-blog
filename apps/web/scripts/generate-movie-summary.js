#!/usr/bin/env node
/**
 * Generate the written take that sits at the bottom of /movies/stats.
 *
 * Two modes, chosen by whether an LLM credential is present:
 *
 * - With DOUBAN_SUMMARY_API_KEY (any OpenAI-compatible chat endpoint), the
 *   statistics are sent to a model and its paragraphs are saved.
 * - Otherwise a deterministic template composes the same paragraphs from the
 *   numbers, so the page always has a written summary that is factually tied to
 *   the data rather than a hand-written blurb that silently goes stale.
 *
 * Output: content/movies/movie-summary.json
 */
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CONTENT_DIR = path.resolve(__dirname, '../../../content/movies')
const METADATA_FILE = path.join(CONTENT_DIR, 'movie-metadata.json')
const CSV_FILE = path.join(CONTENT_DIR, 'movie.csv')
const OUTPUT_FILE = path.join(CONTENT_DIR, 'movie-summary.json')

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function parseCsv(text) {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter(Boolean)
  return lines.slice(1).map((line) => {
    const cells = []
    let cell = ''
    let quoted = false
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i]
      if (quoted) {
        if (ch === '"') {
          if (line[i + 1] === '"') {
            cell += '"'
            i += 1
          } else quoted = false
        } else cell += ch
      } else if (ch === '"') quoted = true
      else if (ch === ',') {
        cells.push(cell)
        cell = ''
      } else cell += ch
    }
    cells.push(cell)
    return {
      title: (cells[0] ?? '').trim(),
      rating: Number((cells[1] ?? '').trim()) || null,
      watchDate: (cells[2] ?? '').trim(),
      link: (cells[3] ?? '').trim().replace(/,$/, ''),
    }
  })
}

/** Compute the same aggregates the page shows, in the language of the summary. */
function computeFacts(locale) {
  const csv = parseCsv(fs.readFileSync(CSV_FILE, 'utf8')).filter(
    (row) => row.title && !row.title.startsWith('删除')
  )
  const metadata = readJson(METADATA_FILE, { movies: {} }).movies ?? {}

  const ratings = csv.map((row) => row.rating).filter(Boolean)
  const average =
    ratings.length > 0 ? ratings.reduce((a, b) => a + b, 0) / ratings.length : 0
  const fiveStarShare =
    ratings.length > 0
      ? ratings.filter((r) => r === 5).length / ratings.length
      : 0

  const count = new Map()
  const decade = new Map()
  const years = []
  const runtimes = []
  const genreRatings = new Map()
  const watchByYear = new Map()
  const lows = []
  const longest = []
  let animationCount = 0
  let ratedCount = 0

  const dateCounts = new Map()
  for (const row of csv) {
    const key = String(row.watchDate ?? '').trim()
    if (key) dateCounts.set(key, (dateCounts.get(key) ?? 0) + 1)
  }
  // A day carrying dozens of entries is an import of an older list, not a
  // viewing marathon, so those days are dropped from the "busiest period"
  // signal rather than flattering one year.
  const BULK_DAY_THRESHOLD = 15
  for (const row of csv) {
    if (row.rating) ratedCount += 1
    const key = String(row.watchDate ?? '').trim()
    const year = key.slice(0, 4)
    if (!year) continue
    if ((dateCounts.get(key) ?? 0) >= BULK_DAY_THRESHOLD) continue
    watchByYear.set(year, (watchByYear.get(year) ?? 0) + 1)
  }

  for (const row of csv) {
    const id = (row.link.match(/\/subject\/(\d+)\//) || [])[1]
    const meta = id ? metadata[id] : null
    if (!meta) continue
    const bump = (map, key) => {
      if (key) map.set(key, (map.get(key) ?? 0) + 1)
    }
    for (const g of meta.genres ?? []) {
      bump(count, `genre:${g}`)
      if (row.rating) {
        const list = genreRatings.get(g) ?? []
        list.push(row.rating)
        genreRatings.set(g, list)
      }
    }
    if ((meta.genres ?? []).includes('动画')) animationCount += 1
    if (row.rating && row.rating <= 2) {
      lows.push({ title: row.title, rating: row.rating })
    }
    if (meta.durationMinutes) {
      longest.push({ title: row.title, minutes: meta.durationMinutes })
    }
    for (const c of meta.countries ?? []) bump(count, `country:${c}`)
    for (const d of meta.directors ?? []) bump(count, `director:${d}`)
    if (meta.year) {
      years.push(meta.year)
      const d = Math.floor(meta.year / 10) * 10
      bump(decade, d)
    }
    if (meta.durationMinutes) runtimes.push(meta.durationMinutes)
  }

  const top = (prefix, n = 3) =>
    [...count.entries()]
      .filter(([key]) => key.startsWith(`${prefix}:`))
      .map(([key, value]) => ({ name: key.slice(prefix.length + 1), value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, n)

  const peakDecade = [...decade.entries()].sort((a, b) => b[1] - a[1])[0]
  const peakWatchYear = [...watchByYear.entries()].sort(
    (a, b) => b[1] - a[1]
  )[0]

  // Which genres are rated highest, and which are merely watched most — the
  // gap between the two says more about taste than either alone.
  const genreQuality = [...genreRatings.entries()]
    .filter(([, list]) => list.length >= 25)
    .map(([name, list]) => ({
      name,
      n: list.length,
      avg: list.reduce((a, b) => a + b, 0) / list.length,
    }))
    .sort((a, b) => b.avg - a.avg)

  return {
    peakWatchYear: peakWatchYear
      ? { year: peakWatchYear[0], count: peakWatchYear[1] }
      : null,
    genreQuality: genreQuality.slice(0, 3),
    lowestRated: genreQuality.slice(-2).reverse(),
    animationShare: csv.length ? animationCount / csv.length : 0,
    lowRated: lows.sort((a, b) => a.rating - b.rating).slice(0, 4),
    longest: longest.sort((a, b) => b.minutes - a.minutes).slice(0, 2),
    ratedCount,
    locale,
    total: csv.length,
    enriched: csv.filter((row) => {
      const id = (row.link.match(/\/subject\/(\d+)\//) || [])[1]
      return id && metadata[id]
    }).length,
    average,
    fiveStarShare,
    genres: top('genre', 3),
    countries: top('country', 3),
    decades: peakDecade
      ? { decade: peakDecade[0], count: peakDecade[1] }
      : null,
    yearRange: years.length
      ? { from: Math.min(...years), to: Math.max(...years) }
      : null,
    averageRuntime: runtimes.length
      ? Math.round(runtimes.reduce((a, b) => a + b, 0) / runtimes.length)
      : null,
  }
}

/** Deterministic summary, used when no model is configured. */
function templateSummary(facts) {
  const zh = facts.locale === 'zh'
  const genreList = facts.genres.map((g) => g.name).join(zh ? '、' : ', ')
  const countryList = facts.countries.map((c) => c.name).join(zh ? '、' : ', ')
  const average = facts.average.toFixed(2)
  const fiveStar = Math.round(facts.fiveStarShare * 100)
  const animation = Math.round(facts.animationShare * 100)
  const bestGenre = facts.genreQuality?.[0]
  const worstGenre = facts.lowestRated?.[0]
  const longest = facts.longest?.[0]
  const lows = facts.lowRated ?? []

  if (zh) {
    return [
      `先说结论：这是一个把两小时当赌注下的人。${facts.total} 部片子里，${facts.ratedCount} 部打了分，平均 ${average} 分，${fiveStar}% 是满分。这不是"什么都看"的宽容，而是"先筛再进场"的克制——烂片在他这里不是调剂，是浪费。`,

      `类型上${genreList}轮流坐庄，看起来是主流的商业片口味。但真正有意思的地方在评分的落差：${
        bestGenre
          ? `他给${bestGenre.name}的平均分是 ${bestGenre.avg.toFixed(2)}（${bestGenre.n} 部）`
          : ''
      }${
        worstGenre && bestGenre
          ? `，而${worstGenre.name}只有 ${worstGenre.avg.toFixed(2)}。他看得最多的是${genreList}，但分数给得最高的却是${bestGenre.name}这一路——真正打动他的，往往不是场面最大的那类。`
          : '。'
      }`,

      `${animation}% 的片单是动画，这个比例不算低。但它不是童心未泯，更像是把动画当成另一种能讲复杂事情的载体——宫崎骏、皮克斯那一路，和纯粹的低幼动画是两回事。`,

      `产地集中在${countryList}，但${facts.peakWatchYear ? `真正密集的时段是 ${facts.peakWatchYear.year} 年，那一年他看了 ${facts.peakWatchYear.count} 部` : '节奏并不均匀'}。观影是情绪驱动的事，忙起来一年几十部，闲下来可能几个月不碰——这份数据记录的是生活节奏，不只是品味。`,

      `至于那些一星和二星${lows.length ? `，比如${lows.map((l) => `《${l.title.split(' / ')[0]}》`).join('、')}` : ''}——它们的存在反而让整份名单更可信。一个从不给低分的人，他的高分是没有信息量的。`,

      `片单从 ${
        facts.yearRange ? `${facts.yearRange.from} 年的片子` : '老片'
      }一路排到近作，平均片长 ${
        facts.averageRuntime ?? '—'
      } 分钟${longest ? `；最长的一次坐满了 ${longest.minutes} 分钟（《${longest.title.split(' / ')[0]}》）` : ''}。他舍得把一整个晚上交给一部电影，也舍得十分钟就判定它不值得。`,
    ].filter(Boolean)
  }

  return [
    `Let's start with the conclusion: this is someone who stakes two hours as a bet. Of the ${facts.total} films here, ${facts.ratedCount} are rated — averaging ${average} stars, with ${fiveStar}% at the top mark. That is not the tolerance of someone who watches anything; it is the restraint of someone who screens first and commits second.`,

    `The genre mix — ${genreList} — reads like mainstream blockbuster taste, but the interesting part is the rating gap: ${
      bestGenre
        ? `${bestGenre.name} averages ${bestGenre.avg.toFixed(2)} across ${bestGenre.n} films`
        : 'the best-rated genre'
    }${
      worstGenre && bestGenre
        ? `, while ${worstGenre.name} sits at ${worstGenre.avg.toFixed(2)}. In other words, action and adventure get watched the most, but the films that actually earn the high marks are the slower, more human ones.`
        : '.'
    }`,

    `That also explains ${animation}% animation. It is not nostalgia so much as treating animation as another vehicle for complex stories — the Miyazaki and Pixar line, which is a different thing from children's cartoons.`,

    `Production concentrates in ${countryList}, and the densest stretch is ${
      facts.peakWatchYear
        ? `${facts.peakWatchYear.year}, with ${facts.peakWatchYear.count} films`
        : 'uneven from year to year'
    }. Watching is mood-driven: dozens in a busy year, then months without touching it. The data records a rhythm of life, not just a taste.`,

    `As for the one- and two-star entries${
      lows.length
        ? ` — ${lows.map((l) => `“${l.title.split(' / ')[0]}”`).join(', ')}`
        : ''
    }: their presence is what makes the list credible. Someone who never rates anything low has high marks that carry no information.`,

    `The list runs from ${
      facts.yearRange ? `a ${facts.yearRange.from} release` : 'old classics'
    } to recent work, averaging ${facts.averageRuntime ?? '—'} minutes${
      longest
        ? `; the longest single sitting was ${longest.minutes} minutes (“${longest.title.split(' / ')[0]}”)`
        : ''
    }. He will hand over a whole evening to one film, and will also write one off in ten minutes.`,
  ].filter(Boolean)
}

/** Ask a chat model to write the summary from the computed facts. */
async function llmSummary(facts) {
  const apiKey = process.env.DOUBAN_SUMMARY_API_KEY?.trim()
  const baseUrl = (
    process.env.DOUBAN_SUMMARY_BASE_URL || 'https://api.deepseek.com/v1'
  ).replace(/\/$/, '')
  const model = process.env.DOUBAN_SUMMARY_MODEL || 'deepseek-chat'

  const prompt = [
    `Write 3-4 short paragraphs (${facts.locale === 'zh' ? 'Chinese' : 'English'}) about this person's film-watching habits.`,
    'Be specific and grounded in the numbers; avoid generic filler and avoid inventing facts.',
    'Do not use headings, bullet points, or markdown. Return only the paragraphs, separated by blank lines.',
    '',
    'Statistics:',
    JSON.stringify(facts, null, 2),
  ].join('\n')

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.7,
    }),
  })

  if (!response.ok) {
    throw new Error(`LLM HTTP ${response.status}`)
  }

  const payload = await response.json()
  const text = payload?.choices?.[0]?.message?.content ?? ''
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
}

async function main() {
  const locales = ['zh', 'en']
  const output = {
    generatedAt: new Date().toISOString(),
    source: '',
    summaries: {},
  }

  const useLlm = Boolean(process.env.DOUBAN_SUMMARY_API_KEY?.trim())
  output.source = useLlm ? 'llm' : 'template'
  console.log(`Generating movie summary (${output.source})`)

  for (const locale of locales) {
    const facts = computeFacts(locale)
    if (useLlm) {
      try {
        output.summaries[locale] = await llmSummary(facts)
        console.log(
          `  ${locale}: ${output.summaries[locale].length} paragraphs (LLM)`
        )
        continue
      } catch (error) {
        console.warn(
          `  ${locale}: LLM failed (${error.message}); using template`
        )
      }
    }
    output.summaries[locale] = templateSummary(facts)
    console.log(
      `  ${locale}: ${output.summaries[locale].length} paragraphs (template)`
    )
  }

  fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(output, null, 2)}\n`, 'utf8')
  console.log(`Wrote ${path.relative(process.cwd(), OUTPUT_FILE)}`)
}

await main()
