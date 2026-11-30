import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'
import {
  createSteamStaticLibrary,
  getSteamConfig,
  SteamConfigError,
  SteamHttpError,
} from '../server/steam-dashboard.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const PROJECT_ROOT = path.resolve(__dirname, '..')
const OUTPUT_FILE = path.resolve(
  __dirname,
  '../../../content/games/steam-library.json'
)
const VERSION_FILE = path.resolve(
  __dirname,
  '../../../content/games/steam-library-version.json'
)

Object.assign(
  process.env,
  loadEnv(process.env.NODE_ENV || 'production', PROJECT_ROOT, '')
)

function writeDashboardFile(payload) {
  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true })

  const tempFile = `${OUTPUT_FILE}.tmp`
  fs.writeFileSync(tempFile, `${JSON.stringify(payload, null, 2)}\n`, 'utf-8')
  fs.renameSync(tempFile, OUTPUT_FILE)
}

function mergeLocalizedNames(payload, previousPayload) {
  const namesByAppId = new Map(
    (Array.isArray(previousPayload?.games) ? previousPayload.games : [])
      .filter((game) => game?.nameZh)
      .map((game) => [game.appid, game.nameZh])
  )

  const addNames = (games) =>
    Array.isArray(games)
      ? games.map((game) => {
          const nameZh = namesByAppId.get(game.appid)
          return nameZh ? { ...game, nameZh } : game
        })
      : games

  return {
    ...payload,
    games: addNames(payload.games),
    featured: addNames(payload.featured),
  }
}

function formatSyncError(error) {
  if (error instanceof SteamConfigError) {
    return `${error.code}: ${error.message}`
  }

  if (error instanceof SteamHttpError) {
    return `STEAM_HTTP_${error.status}: ${error.message}`
  }

  return error instanceof Error ? error.message : String(error)
}

async function main() {
  const config = getSteamConfig(process.env)

  console.log(`Syncing Steam dashboard to ${OUTPUT_FILE}`)
  console.log(`Steam profile: ${config.steamId}`)

  try {
    let previousPayload = null
    try {
      previousPayload = JSON.parse(
        await fs.promises.readFile(OUTPUT_FILE, 'utf8')
      )
    } catch {
      previousPayload = null
    }

    const payload = mergeLocalizedNames(
      await createSteamStaticLibrary(config),
      previousPayload
    )

    writeDashboardFile(payload)

    // The client appends this timestamp to /api/steam so cache entries are
    // naturally versioned: a fresh snapshot gets a fresh URL, while unchanged
    // snapshots can still be cached by Chrome and the edge.
    fs.mkdirSync(path.dirname(VERSION_FILE), { recursive: true })
    const tempVersionFile = `${VERSION_FILE}.tmp`
    fs.writeFileSync(
      tempVersionFile,
      `${JSON.stringify({ generatedAt: payload.generatedAt }, null, 2)}\n`,
      'utf-8'
    )
    fs.renameSync(tempVersionFile, VERSION_FILE)

    console.log(
      `Steam library snapshot updated: ${payload.summary.gameCount} games, ${payload.summary.totalUnlockedAchievements} achievements`
    )
  } catch (error) {
    if (fs.existsSync(OUTPUT_FILE)) {
      console.warn(
        `Steam sync failed, keeping existing dashboard file. ${formatSyncError(error)}`
      )
      return
    }

    console.error(`Steam sync failed. ${formatSyncError(error)}`)
    process.exitCode = 1
  }
}

await main()
