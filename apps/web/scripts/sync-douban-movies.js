#!/usr/bin/env node
/**
 * Sync the Douban "看过" (watched) list into content/movies/movie.csv.
 *
 * Design constraints, learned from the shipped data:
 *
 * - The CSV is hand-curated, not a raw export: the author keeps entries that
 *   Douban no longer shows publicly, and marks removals with a `删除…` title.
 *   So this script merges instead of overwriting, and never drops a row it did
 *   not see upstream.
 * - `douban export` reads all three statuses with the CLI's own paging delay,
 *   which is the only batch path that spaces requests; `douban user` would
 *   fetch the same pages with no pause and trips the anti-bot challenge.
 *
 * Usage:
 *   node scripts/sync-douban-movies.js
 *   node scripts/sync-douban-movies.js --dry-run
 *   node scripts/sync-douban-movies.js --metadata --metadata-limit 120
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'
import { DoubanCliError, runDoubanJson } from './lib/douban-cli.js'
import {
  enrichWithTmdb,
  hasTmdbCredentials,
  TmdbAuthError,
} from './lib/tmdb-enrich.js'
import {
  readJsonIfExists,
  readMovieCsv,
  serializeMovieCsv,
  sleep,
  writeJsonAtomic,
  writeTextAtomic,
} from './lib/movie-csv.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')
const CONTENT_DIR = path.resolve(__dirname, '../../../content/movies')
const CSV_FILE = path.join(CONTENT_DIR, 'movie.csv')
const METADATA_FILE = path.join(CONTENT_DIR, 'movie-metadata.json')

Object.assign(
  process.env,
  loadEnv(process.env.NODE_ENV || 'production', PROJECT_ROOT, '')
)

const DOUBAN_USER_ID = process.env.DOUBAN_USER_ID?.trim() || '191287070'

/** Save the metadata cache every N new entries so a long run is resumable. */
const METADATA_FLUSH_EVERY = 25

/** How many times an incomplete entry may be retried before it is left alone. */
const MAX_METADATA_ATTEMPTS = 3

/**
 * Whether a cached entry still lacks facets the stats page ranks by.
 *
 * A Douban-sourced entry has no cast at all, so it only counts as incomplete
 * when a TMDB credential is available to fill that gap.
 */
function isIncompleteEntry(entry) {
  if (!entry || typeof entry !== 'object') return true
  if (!entry.year) return true
  // Covers were added to the pipeline after the first cache was built, so
  // entries stored without one are treated as incomplete and re-fetched.
  if (!entry.cover) return true
  if (!Array.isArray(entry.genres) || entry.genres.length === 0) return true
  if (!Array.isArray(entry.directors) || entry.directors.length === 0)
    return true
  return false
}

function parseArgs(argv) {
  const options = {
    dryRun: false,
    delayMs: 1000,
    limit: 3000,
    metadata: false,
    metadataDelayMs: 1500,
    metadataLimit: 120,
    force: false,
    userId: DOUBAN_USER_ID,
  }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const next = () => argv[++index]

    if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--metadata') options.metadata = true
    else if (arg === '--force') options.force = true
    else if (arg === '--delay')
      options.delayMs = Math.max(0, Number(next()) * 1000 || 0)
    else if (arg === '--limit')
      options.limit = Math.max(1, Number(next()) || 3000)
    else if (arg === '--userId') options.userId = String(next()).trim()
    else if (arg === '--metadata-delay')
      options.metadataDelayMs = Math.max(0, Number(next()) * 1000 || 0)
    else if (arg === '--metadata-limit')
      options.metadataLimit = Math.max(0, Math.trunc(Number(next())) || 0)
    else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Sync the Douban watched list into content/movies/movie.csv.',
          '',
          '  --dry-run              report the diff without writing files',
          '  --userId <id>          Douban user id (default: DOUBAN_USER_ID or 191287070)',
          '  --delay <seconds>      pause between upstream pages (default: 1)',
          '  --limit <n>            max entries to read per status (default: 3000)',
          '  --metadata             also refresh year/genre metadata',
          '  --metadata-limit <n>   details to fetch this run, 0 = all (default: 120)',
          '  --metadata-delay <s>   pause between detail requests (default: 1.5)',
          '  --force                re-fetch metadata already cached',
        ].join('\n')
      )
      process.exit(0)
    }
  }

  return options
}

/** Fetch one status set through `douban export`, which paces its own paging. */
async function fetchWatchedEntries(options, tempFile) {
  const result = await runDoubanJson(
    [
      'export',
      options.userId,
      '-o',
      tempFile,
      '--format',
      'json',
      '--limit',
      String(options.limit),
      '--delay',
      String(options.delayMs / 1000),
    ],
    { timeoutMs: 15 * 60 * 1000 }
  )

  const payload = result.data ?? readJsonIfExists(tempFile, null)
  if (!payload) {
    throw new DoubanCliError(
      `douban export 没有产出可读的 JSON：${result.stdout || '(空输出)'}`,
      { code: 'NO_PAYLOAD' }
    )
  }
  const items = Array.isArray(payload?.items)
    ? payload.items
    : Array.isArray(payload?.entries)
      ? payload.entries
      : []

  const watched = items.filter((item) => item?.status === 'collect')
  const metadata = payload?.metadata ?? {}
  const warnings = [...result.warnings, ...(metadata.warnings ?? [])]

  return {
    watched,
    partial: metadata.partial === true || warnings.length > 0,
    warnings,
    exportedAt: metadata.exported_at ?? '',
  }
}

function formatRating(value) {
  const rating = Number(value)
  return Number.isFinite(rating) && rating >= 1 && rating <= 5
    ? String(Math.trunc(rating))
    : ''
}

function formatDate(value) {
  const match = String(value ?? '').match(/\d{4}-\d{2}-\d{2}/)
  return match ? match[0] : ''
}

/**
 * Merge upstream entries into the existing rows.
 *
 * Rules:
 * - A `删除…` tombstone hides its subject id from upstream for good.
 * - Upstream entries update rating/date/url but never overwrite the curated
 *   title, which carries the `中文名 / Original Title` split the site parses.
 * - Rows the export did not return (private or signed-in-only entries) survive
 *   untouched, so an anonymous run cannot silently shrink the list.
 */
function mergeRows(existingRows, watched) {
  const tombstones = existingRows.filter((row) => row.removed)
  const retained = existingRows.filter((row) => !row.removed)

  const tombstonedIds = new Set(
    tombstones.map((row) => row.subjectId).filter(Boolean)
  )
  const retainedById = new Map(
    retained.filter((row) => row.subjectId).map((row) => [row.subjectId, row])
  )

  const added = []
  const updated = []
  const seenIds = new Set()

  for (const item of watched) {
    const subjectId = String(item?.id ?? '').trim()
    if (!/^\d+$/.test(subjectId)) continue
    if (tombstonedIds.has(subjectId)) continue
    if (seenIds.has(subjectId)) continue
    seenIds.add(subjectId)

    const watchDate = formatDate(item.date)
    const rating = formatRating(item.rating)
    const upstreamTitle = String(item.title ?? '').trim()
    const link = `https://movie.douban.com/subject/${subjectId}/`

    const existing = retainedById.get(subjectId)
    if (existing) {
      if (existing.watchDate !== watchDate || existing.rating !== rating) {
        updated.push({
          before: { ...existing },
          after: {
            ...existing,
            watchDate,
            rating,
          },
        })
      }
      existing.watchDate = watchDate
      existing.rating = rating
      continue
    }

    if (!upstreamTitle) continue
    const row = {
      title: upstreamTitle,
      rating,
      watchDate,
      link,
      subjectId,
      removed: false,
    }
    // Collected separately: the merge step places these into the existing
    // order, so pushing here as well would duplicate them.
    retainedById.set(subjectId, row)
    added.push(row)
  }

  const sorted = insertNewRowsByDate(retained, added)

  return { rows: [...tombstones, ...sorted], added, updated, tombstonedIds }
}

/**
 * Place new entries into the existing order instead of re-sorting everything.
 *
 * The file is roughly chronological (oldest first) but the author has tuned the
 * order within a day, and re-sorting by id would rewrite hundreds of unrelated
 * lines on every sync. Existing rows keep their relative order; a new row goes
 * just before the first existing row that is strictly newer.
 */
function insertNewRowsByDate(retained, added) {
  if (added.length === 0) return retained

  const rows = [...retained]
  const sortedNew = [...added].sort((a, b) =>
    a.watchDate.localeCompare(b.watchDate)
  )

  for (const row of sortedNew) {
    const index = rows.findIndex(
      (candidate) =>
        candidate !== row &&
        candidate.watchDate !== '' &&
        (row.watchDate === '' ? false : candidate.watchDate > row.watchDate)
    )
    if (index === -1) {
      // Undated or newest rows go after the list so they stay at the bottom.
      rows.push(row)
    } else {
      rows.splice(index, 0, row)
    }
  }

  return rows
}

/** Keep only the fields the analytics/UI layer consumes, so the file stays small. */
function pickMetadata(detail) {
  const year = String(detail?.year ?? '').match(/\d{4}/)
  const durationText = Array.isArray(detail?.durations)
    ? detail.durations.join(' ')
    : String(detail?.durations ?? '')
  const durationMinutes = Number(
    (durationText.match(/(\d+)\s*分钟/) || [])[1] ?? 0
  )

  return {
    year: year ? Number(year[0]) : null,
    type: String(detail?.type ?? 'movie'),
    genres: Array.isArray(detail?.genres) ? detail.genres : [],
    countries: Array.isArray(detail?.countries) ? detail.countries : [],
    languages: Array.isArray(detail?.languages) ? detail.languages : [],
    directors: Array.isArray(detail?.directors) ? detail.directors : [],
    durationMinutes: durationMinutes > 0 ? durationMinutes : null,
    rating: String(detail?.rating ?? ''),
    originalTitle: String(detail?.original_title ?? ''),
    cover: String(detail?.cover ?? detail?.cover_url ?? ''),
  }
}

/**
 * Fetch movie details for entries missing from the cache.
 *
 * Stops at the first rate limit and keeps what it already has: a partial cache
 * is still useful, and the next run resumes from it.
 */
async function syncMetadata(options, rows, logger) {
  const cache = readJsonIfExists(METADATA_FILE, {})
  const movies = cache && typeof cache.movies === 'object' ? cache.movies : {}

  // A cached entry is normally done, which is what keeps a re-run cheap: with
  // 800+ films already stored the monthly job only touches new releases.
  // Entries that were stored but lack the facets the stats page needs are
  // retried a bounded number of times, so one bad lookup cannot be re-fetched
  // forever.
  const pending = options.force
    ? rows
    : rows.filter((row) => {
        const entry = movies[row.subjectId]
        if (!entry) return true
        if ((entry.attempts ?? 0) >= MAX_METADATA_ATTEMPTS) return false
        return isIncompleteEntry(entry)
      })

  if (pending.length === 0) {
    logger('metadata: cache is complete')
    return { cache: { ...cache, movies }, fetched: 0, pending: 0, stopped: '' }
  }

  const batch =
    options.metadataLimit > 0
      ? pending.slice(0, options.metadataLimit)
      : pending

  let useTmdb = hasTmdbCredentials()
  let useDouban = true
  logger(
    `metadata: ${pending.length} missing, fetching ${batch.length} this run` +
      (useTmdb ? ' (TMDB first, Douban as fallback)' : ' (Douban only)')
  )

  let fetched = 0
  let stopped = ''
  let consecutiveFailures = 0
  const MAX_CONSECUTIVE_FAILURES = 3

  const buildPayload = () => ({
    syncedAt: new Date().toISOString(),
    source: useTmdb ? 'tmdb + douban-cli movie <id>' : 'douban-cli movie <id>',
    complete: batch.length >= pending.length,
    movies,
  })

  for (const row of batch) {
    const subjectId = row.subjectId
    const attemptNumber = (movies[subjectId]?.attempts ?? 0) + 1

    // TMDB is the bulk source: no per-IP limit, and it carries the same
    // facets. Douban is consulted only when TMDB cannot identify the film.
    if (useTmdb) {
      try {
        const enriched = await enrichWithTmdb(row, {})
        if (enriched) {
          movies[subjectId] = {
            ...enriched,
            attempts: attemptNumber,
            fetchedAt: new Date().toISOString(),
          }
          fetched += 1
          consecutiveFailures = 0
          if (fetched % METADATA_FLUSH_EVERY === 0) {
            writeJsonAtomic(METADATA_FILE, buildPayload())
            logger(`metadata: saved ${fetched} so far`)
          }
          if (options.metadataDelayMs > 0) {
            await sleep(Math.min(options.metadataDelayMs, 300))
          }
          continue
        }
      } catch (error) {
        if (error instanceof TmdbAuthError) {
          // A rejected key would fail every row, so stop trying TMDB.
          logger(`metadata: TMDB 不可用（${error.message}），改用豆瓣`)
          useTmdb = false
        }
      }
    }

    if (!useDouban) continue

    try {
      const { data } = await runDoubanJson(['movie', subjectId, '--json'], {
        timeoutMs: 60 * 1000,
      })
      if (data && typeof data === 'object') {
        movies[subjectId] = {
          ...pickMetadata(data),
          source: 'douban',
          attempts: attemptNumber,
          fetchedAt: new Date().toISOString(),
        }
        fetched += 1
        consecutiveFailures = 0
      }
    } catch (error) {
      const code = error instanceof DoubanCliError ? error.code : 'UNKNOWN'
      const message = error instanceof Error ? error.message : String(error)
      consecutiveFailures += 1

      if (error?.retryable || consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        stopped =
          `${code}: ${message}` +
          (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES
            ? ` (${consecutiveFailures} failures in a row)`
            : '')
        logger(`metadata: stopped after ${fetched} entries — ${stopped}`)
        logger(
          'metadata: Douban is throttling this network; switching to TMDB-only for the rest of this run.'
        )
        // Douban throttles the whole IP, so every further fallback would fail
        // too. TMDB is still fine, so keep enriching instead of aborting.
        useDouban = false
        consecutiveFailures = 0
        if (!useTmdb) break
        continue
      }
      logger(`metadata: skipped ${subjectId} — ${code}: ${message}`)
    }

    if (fetched > 0 && fetched % METADATA_FLUSH_EVERY === 0) {
      writeJsonAtomic(METADATA_FILE, buildPayload())
      logger(`metadata: saved ${fetched} so far`)
    }

    if (options.metadataDelayMs > 0) await sleep(options.metadataDelayMs)
  }

  return { cache: buildPayload(), fetched, pending: pending.length, stopped }
}

function summarize({ added, updated, rows }) {
  const real = rows.filter((row) => !row.removed)
  const lines = [
    `watched entries: ${real.length}`,
    `new: ${added.length}${
      added.length
        ? ` (${added
            .slice(0, 5)
            .map((row) => row.title)
            .join('; ')}${added.length > 5 ? '…' : ''})`
        : ''
    }`,
    `changes: ${updated.length}`,
  ]

  for (const change of updated.slice(0, 10)) {
    const before = `${change.before.rating || '-'}@${change.before.watchDate || '-'}`
    const after = `${change.after.rating || '-'}@${change.after.watchDate || '-'}`
    lines.push(`  ${change.after.title}: ${before} → ${after}`)
  }

  if (updated.length > 10) lines.push(`  … and ${updated.length - 10} more`)
  return lines.join('\n')
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const log = (message) => console.log(message)

  // The sync only ever runs when you invoke it: there is no scheduled job and
  // the build never fetches. Douban's login lives in the local keychain and
  // expires after 30 days, so a background run would silently degrade to the
  // public list instead of failing loudly. DOUBAN_SYNC_OFFLINE=1 still short-
  // circuits it for a CI setup that only needs the committed data.
  if (process.env.DOUBAN_SYNC_OFFLINE === '1') {
    log('DOUBAN_SYNC_OFFLINE=1; keeping the committed movie data.')
    return
  }

  log(`Syncing Douban movies for user ${options.userId}`)
  log(`CSV: ${path.relative(PROJECT_ROOT, CSV_FILE)}`)

  const existingRows = readMovieCsv(CSV_FILE)
  const tempFile = path.join(os.tmpdir(), `douban-export-${Date.now()}.json`)

  let watched
  let partial = false
  let warnings = []
  let exportFailed = false

  try {
    const result = await fetchWatchedEntries(options, tempFile)
    watched = result.watched
    partial = result.partial
    warnings = result.warnings
    log(`fetched ${watched.length} watched entries`)
    if (partial) {
      log(
        `incomplete upstream result (${warnings.length} warnings); merging anyway`
      )
      for (const warning of warnings.slice(0, 5)) log(`  ! ${warning}`)
    }
  } catch (error) {
    const code = error instanceof DoubanCliError ? error.code : 'UNKNOWN'
    const message = error instanceof Error ? error.message : String(error)
    console.error(`Douban export failed [${code}]: ${message}`)
    if (error?.retryable) {
      console.error(
        'Douban asked for a verification or rate-limited the request; wait a few minutes, or run `douban login` so the CLI reuses your browser session.'
      )
    }
    console.error('Keeping the current movie.csv unchanged.')
    exportFailed = true
    watched = []
  } finally {
    fs.rmSync(tempFile, { force: true })
  }

  // A failed list read must not block metadata enrichment: the detail endpoint
  // is a different, far more forgiving path, and the CSV already has every id.
  if (exportFailed) {
    if (options.metadata) {
      const rows = readMovieCsv(CSV_FILE).filter(
        (row) => !row.removed && row.subjectId
      )
      log(`continuing with metadata for ${rows.length} movies from the CSV`)
      const result = await syncMetadata(options, rows, log)
      writeJsonAtomic(METADATA_FILE, result.cache)
      log(
        `metadata: ${Object.keys(result.cache.movies).length} cached (${result.fetched} fetched this run)`
      )
    }
    // A local run should fail loudly: an expired login silently falls back to
    // the public list, which is missing private entries.
    process.exitCode = 1
    return
  }

  const merged = mergeRows(existingRows, watched)
  log(summarize(merged))

  const shouldWrite = merged.added.length > 0 || merged.updated.length > 0

  if (options.dryRun) {
    log('dry run: no files written')
    return
  }

  if (shouldWrite) {
    writeTextAtomic(CSV_FILE, serializeMovieCsv(merged.rows))
    log(`wrote ${path.relative(PROJECT_ROOT, CSV_FILE)}`)
  } else {
    log('movie.csv already up to date')
  }

  if (options.metadata) {
    const watchedRows = merged.rows.filter(
      (row) => !row.removed && row.subjectId
    )
    const result = await syncMetadata(options, watchedRows, log)
    writeJsonAtomic(METADATA_FILE, result.cache)
    log(
      `metadata: ${Object.keys(result.cache.movies).length} cached (${result.fetched} fetched this run)`
    )
    if (result.stopped) {
      log('metadata run stopped early; rerun later to continue')
    }
  }
}

await main()
