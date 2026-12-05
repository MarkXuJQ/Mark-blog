/**
 * Shared helpers for the Douban movie sync.
 *
 * `content/movies/movie.csv` is the hand-authored list the site ships; this
 * module keeps its exact on-disk dialect (UTF-8 BOM, CRLF, every cell quoted,
 * a stray trailing comma) so a regenerated file shows a real diff only for the
 * rows that changed.
 */
import fs from 'node:fs'
import path from 'node:path'

export const CSV_HEADER = ['片名', '个人评分', '打分日期', '影片链接']

/** Cell quoting that matches `douban export` (and the shipped file). */
function csvCell(value) {
  const text = String(value ?? '')
  const probe = text.replace(/^\uFEFF+/, '').trimStart()
  const safe = /^[=+\-@]/.test(probe) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}

/**
 * One row in the shipped dialect: quoted cells, then the trailing comma.
 * The header line is written bare instead — that is how the shipped file looks.
 */
export function formatCsvRow(cells) {
  return cells.map(csvCell).join(',') + ','
}

export function serializeMovieCsv(rows) {
  const lines = [CSV_HEADER.join(',')]
  for (const row of rows) {
    lines.push(formatCsvRow([row.title, row.rating, row.watchDate, row.link]))
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n'
}

function parseCsvLine(line) {
  const cells = []
  let cell = ''
  let quoted = false

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]

    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          cell += '"'
          index += 1
        } else {
          quoted = false
        }
      } else {
        cell += char
      }
      continue
    }

    if (char === '"') {
      quoted = true
    } else if (char === ',') {
      cells.push(cell)
      cell = ''
    } else {
      cell += char
    }
  }

  cells.push(cell)
  return cells
}

export function subjectIdFromLink(link) {
  return (String(link ?? '').match(/\/subject\/(\d+)\//) || [])[1] ?? ''
}

/**
 * Read the shipped CSV.
 *
 * Rows titled `删除…` are the author's tombstone markers for entries they
 * removed on Douban; they are kept verbatim so a re-sync cannot resurrect them.
 */
export function readMovieCsv(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8')
  const body = raw.replace(/^\uFEFF/, '')
  const lines = body.split(/\r?\n/).filter((line) => line.trim() !== '')

  return lines.slice(1).map((line) => {
    const cells = parseCsvLine(line)
    const title = (cells[0] ?? '').trim()
    const link = (cells[3] ?? '').trim()
    return {
      title,
      rating: (cells[1] ?? '').trim(),
      watchDate: (cells[2] ?? '').trim(),
      link,
      subjectId: subjectIdFromLink(link),
      removed: title.startsWith('删除'),
    }
  })
}

export function writeJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const temp = `${filePath}.tmp`
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  fs.renameSync(temp, filePath)
}

export function writeTextAtomic(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const temp = `${filePath}.tmp`
  fs.writeFileSync(temp, text, 'utf8')
  fs.renameSync(temp, filePath)
}

export function readJsonIfExists(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch {
    return fallback
  }
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
