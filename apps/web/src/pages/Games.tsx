import {
  BarChart3,
  Box,
  CalendarDays,
  Clock3,
  ExternalLink,
  Gamepad2,
  Gift,
  MessageSquareText,
  Sparkles,
  TimerReset,
  Trophy,
  Users,
  X,
} from 'lucide-react'
import { LuList } from 'react-icons/lu'
import { RiGalleryView2 } from 'react-icons/ri'
import {
  startTransition,
  type ReactNode,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { useReducedMotion } from 'framer-motion'
import { Seo } from '@/app/seo/Seo'
import { GameShelf, type GameShelfItem } from '@/components/games/GameShelf'
import { LoadingCat } from '@/components/ui/LoadingCats'
import { Pagination } from '@/components/ui/Pagination'
import { SelectMenu } from '@/components/ui/SelectMenu'
import { SegmentedToggle } from '@/components/ui/SegmentedToggle'
import {
  LibrarySearchField,
  LibrarySearchMobileField,
  LibrarySearchTrigger,
} from '@/components/ui/LibrarySearch'
import { cn } from '@/lib/classNames'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import steamLibraryVersion from '@content/games/steam-library-version.json'

type LoadStatus = 'loading' | 'ready' | 'error'
type GameSort = 'playtime' | 'recent' | 'achievements'
type CardLayout = 'list' | 'grid'

interface SteamProfile {
  steamId: string
  personaName: string
  avatarUrl: string
  avatarGifUrl?: string | null
  profileUrl: string
  reviewsUrl: string
  level?: number | null
  levelProgress?: number | null
  levelXp?: number | null
  levelXpToNext?: number | null
}

interface SteamYearReviewGame {
  appid: number
  name: string
  headerImage?: string | null
  rank: number
  sessions: number
  sharePercent: number
  firstPlayedAt: string | null
}

interface SteamYearReview {
  year: number
  sourceUrl: string
  totalSessions: number
  totalPlaytimeHours: number | null
  platformSessions: {
    windows: number
    macos: number
    linux: number
    controller: number
    vr: number
    deck: number
  }
  platformSharePercent: {
    windows: number
    macos: number
    linux: number
    controller: number
    vr: number
    deck: number
  }
  games: SteamYearReviewGame[]
  achievements: {
    unlocked: number
    rare: number
    games: number
  }
  demosPlayed: number
  playtestsPlayed: number
  months: Array<{ month: string; hours: number; sessions: number }>
  byNumbers: {
    friendsAdded: number
    badgesEarned: number
    reviewsWritten: number
    giftsSent: number
    workshopSubscriptions: number
  }
}

interface SteamSummary {
  gameCount: number
  playedCount: number
  unplayedCount: number
  totalMinutes: number
  totalRecentMinutes: number
  totalUnlockedAchievements: number
  totalAvailableAchievements: number
  featuredAppId: number | null
}

interface SteamAchievementStats {
  unlockedCount: number
  totalCount: number
}

interface SteamGame {
  appid: number
  name: string
  nameZh?: string
  headerImage?: string
  playtimeMinutes: number
  recentPlaytimeMinutes: number
  iconUrl: string
  storeUrl: string
  achievementStats: SteamAchievementStats | null
}

interface SteamFeaturedGame extends SteamGame {
  headerImage: string
  releaseDate: string
}

interface SteamDashboard {
  generatedAt: string
  profile: SteamProfile
  summary: SteamSummary
  featured: SteamFeaturedGame[]
  replay?: SteamYearReview | null
  replays?: SteamYearReview[]
  games: SteamGame[]
  snapshotGeneratedAt?: string
  liveGeneratedAt?: string
}

class SteamDashboardError extends Error {
  status: number
  code: string

  constructor(options: { status: number; code: string; message: string }) {
    super(options.message)
    this.name = 'SteamDashboardError'
    this.status = options.status
    this.code = options.code
  }
}

const GAME_LIBRARY_ROWS_PER_PAGE = 3
const GAME_LIBRARY_LIST_ITEMS_PER_PAGE = 12
const FEATURED_RAIL_DEFAULT_SPEED_PERCENT = 50
const FEATURED_RAIL_FIXED_SPEED_PERCENT = 20
const FEATURED_RAIL_BASE_DURATION_SECONDS = 42
const FEATURED_RAIL_DRAG_CLICK_THRESHOLD = 6
const STEAM_API_URL = `/api/steam?v=${encodeURIComponent(
  steamLibraryVersion.generatedAt
)}`

interface FeaturedRailDragState {
  pointerId: number
  startX: number
  startOffset: number
  hasDragged: boolean
}

function normalizeRailOffset(offset: number, loopWidth: number) {
  if (loopWidth <= 0) return 0

  const positiveOffset = ((offset % loopWidth) + loopWidth) % loopWidth
  return positiveOffset === 0 ? 0 : positiveOffset - loopWidth
}

async function fetchSteamDashboard() {
  // The query param changes whenever the snapshot is regenerated, so Chrome
  // and the edge can cache normally without pinning an old payload.
  const response = await fetch(STEAM_API_URL)
  const payload = await response.json().catch(() => null)

  if (!response.ok) {
    throw new SteamDashboardError({
      status: response.status,
      code:
        typeof payload?.code === 'string'
          ? payload.code
          : 'STEAM_REQUEST_FAILED',
      message:
        typeof payload?.error === 'string'
          ? payload.error
          : `Steam HTTP ${response.status}`,
    })
  }

  return payload as SteamDashboard
}

function formatHours(minutes: number, locale: string) {
  const hours = minutes / 60
  const formatter = new Intl.NumberFormat(locale, {
    minimumFractionDigits: hours > 0 && hours < 10 ? 1 : 0,
    maximumFractionDigits: hours >= 100 ? 0 : 1,
  })
  return formatter.format(hours)
}

function formatInteger(value: number, locale: string) {
  return new Intl.NumberFormat(locale).format(value)
}

function formatAchievementValue(
  stats: SteamAchievementStats | null,
  locale: string
) {
  if (!stats) return '0'

  const unlocked = formatInteger(stats.unlockedCount, locale)
  if (stats.totalCount > 0) {
    return `${unlocked} / ${formatInteger(stats.totalCount, locale)}`
  }

  return unlocked
}

function getSteamLibraryCoverUrl(appid: number) {
  return `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/library_600x900.jpg`
}

function getSteamLibraryHeaderUrl(appid: number) {
  return `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/header.jpg`
}

function getGameDisplayName(game: SteamGame, isZh: boolean) {
  return isZh && game.nameZh?.trim() ? game.nameZh.trim() : game.name
}

const ACHIEVEMENT_MEDAL_SKY = 'rgba(56,189,248,1)'
const ACHIEVEMENT_MEDAL_GOLD = 'rgba(251,191,36,1)'

function GameAchievementMedal() {
  return (
    <svg
      viewBox="0 0 1024 1024"
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      className="h-8 w-8 drop-shadow-[0_1px_3px_rgba(56,189,248,0.35)]"
      aria-hidden="true"
    >
      <path
        d="M401.92 888.32L371.2 750.08l-130.56 57.6 175.36-348.16 161.28 80.64z"
        fill={ACHIEVEMENT_MEDAL_GOLD}
      />
      <path
        d="M396.8 926.72L362.24 768l-148.48 66.56 197.12-392.96 184.32 92.16L396.8 926.72z m-16.64-194.56l26.88 119.04 153.6-305.92L422.4 476.16 268.8 782.08l111.36-49.92z"
        fill={ACHIEVEMENT_MEDAL_SKY}
      />
      <path
        d="M624.64 888.32l30.72-138.24 130.56 57.6-175.36-348.16-161.28 80.64z"
        fill={ACHIEVEMENT_MEDAL_GOLD}
      />
      <path
        d="M629.76 926.72L432.64 533.76l184.32-92.16 197.12 392.96L665.6 768l-35.84 158.72zM467.2 545.28l153.6 305.92 26.88-119.04 111.36 49.92-153.6-305.92-138.24 69.12z"
        fill={ACHIEVEMENT_MEDAL_SKY}
      />
      <path
        d="M719.36 609.28l-96 11.52-70.4 65.28-84.48-46.08-96 11.52-40.96-88.32-84.48-47.36 19.2-94.72-40.96-87.04 70.4-66.56 19.2-94.72 96-11.52 70.4-66.56 84.48 47.36 96-11.52 40.96 88.32 84.48 47.36-19.2 94.72 40.96 87.04-70.4 66.56z"
        fill={ACHIEVEMENT_MEDAL_SKY}
      />
      <path
        d="M554.24 702.72l-89.6-49.92-101.12 12.8-42.24-92.16-89.6-49.92 19.2-99.84-42.24-92.16 74.24-69.12 19.2-99.84 101.12-12.8 74.24-69.12 89.6 49.92 101.12-12.8 42.24 92.16 89.6 49.92-17.92 98.56 42.24 92.16-74.24 69.12-19.2 99.84-101.12 12.8-75.52 70.4z m-83.2-76.8l79.36 44.8 66.56-62.72 90.88-11.52 17.92-89.6 66.56-62.72-38.4-83.2 17.92-89.6-80.64-44.8-38.4-83.2-89.6 12.8-80.64-44.8-66.56 62.72-90.88 11.52-17.92 89.6-66.56 62.72 38.4 83.2-17.92 89.6 80.64 44.8 38.4 83.2 90.88-12.8z"
        fill={ACHIEVEMENT_MEDAL_SKY}
      />
      <path
        d="M353.28 390.4a166.4 166.4 0 1 0 332.8 0 166.4 166.4 0 1 0-332.8 0Z"
        fill={ACHIEVEMENT_MEDAL_GOLD}
      />
      <path
        d="M519.68 569.6c-98.56 0-179.2-80.64-179.2-179.2s80.64-179.2 179.2-179.2 179.2 80.64 179.2 179.2c-1.28 98.56-80.64 179.2-179.2 179.2z m0-332.8c-84.48 0-153.6 69.12-153.6 153.6s69.12 153.6 153.6 153.6 153.6-69.12 153.6-153.6c-1.28-84.48-69.12-153.6-153.6-153.6z"
        fill={ACHIEVEMENT_MEDAL_SKY}
      />
    </svg>
  )
}

function getAchievementProgress(game: SteamGame) {
  const unlockedCount = Math.max(
    0,
    Number(game.achievementStats?.unlockedCount) || 0
  )
  const totalCount = Math.max(0, Number(game.achievementStats?.totalCount) || 0)
  const ratio = totalCount > 0 ? unlockedCount / totalCount : 0
  const widthPercent =
    totalCount > 0 && unlockedCount > 0
      ? Math.max(6, Math.min(100, Math.round(ratio * 100)))
      : 0

  if (totalCount <= 0) {
    return {
      unlockedCount,
      totalCount,
      ratio,
      widthPercent,
      fillClassName: '',
    }
  }

  if (ratio < 0.25) {
    return {
      unlockedCount,
      totalCount,
      ratio,
      widthPercent,
      fillClassName: 'bg-emerald-400',
    }
  }

  if (ratio < 0.6) {
    return {
      unlockedCount,
      totalCount,
      ratio,
      widthPercent,
      fillClassName: 'bg-emerald-600',
    }
  }

  if (ratio < 1) {
    return {
      unlockedCount,
      totalCount,
      ratio,
      widthPercent,
      fillClassName: 'bg-sky-500',
    }
  }

  return {
    unlockedCount,
    totalCount,
    ratio,
    widthPercent,
    fillClassName:
      'bg-[linear-gradient(90deg,#22c55e_0%,#06b6d4_32%,#3b82f6_64%,#f59e0b_100%)]',
  }
}

const STAT_ACCENTS = [
  {
    letter: 'A',
    badge: 'bg-emerald-500 text-white',
    surface: 'bg-[linear-gradient(135deg,#4ade80_0%,#16a34a_100%)]',
    icon: 'text-emerald-500 dark:text-emerald-400',
  },
  {
    letter: 'B',
    badge: 'bg-rose-500 text-white',
    surface: 'bg-[linear-gradient(135deg,#fb7185_0%,#e11d48_100%)]',
    icon: 'text-rose-500 dark:text-rose-400',
  },
  {
    letter: 'X',
    badge: 'bg-blue-500 text-white',
    surface: 'bg-[linear-gradient(135deg,#60a5fa_0%,#2563eb_100%)]',
    icon: 'text-blue-500 dark:text-blue-400',
  },
  {
    letter: 'Y',
    badge: 'bg-amber-400 text-slate-950',
    surface: 'bg-[linear-gradient(135deg,#fde047_0%,#d97706_100%)]',
    icon: 'text-amber-500 dark:text-amber-300',
  },
] as const

function StatTile(props: {
  accentIndex: number
  label: string
  value: string
  hint?: string
  icon: ReactNode
}) {
  const { accentIndex, label, value, hint, icon } = props
  const accent = STAT_ACCENTS[accentIndex] ?? STAT_ACCENTS[0]

  return (
    <div
      className={cn(
        'relative rounded-[1.4rem] p-[3px] shadow-[0_10px_28px_-24px_rgba(15,23,42,0.34)] sm:rounded-3xl dark:shadow-[0_18px_32px_-28px_rgba(0,0,0,0.8)]',
        accent.surface
      )}
    >
      <div className="relative h-full overflow-hidden rounded-[1.2rem] bg-white p-3.5 sm:rounded-[1.35rem] sm:p-4 dark:bg-[#101215]">
        <span
          className={cn(
            'pointer-events-none absolute -right-3 -bottom-5 opacity-[0.10]',
            accent.icon
          )}
          aria-hidden="true"
        >
          {icon}
        </span>

        <div className="relative flex items-start justify-between gap-3">
          <p className="min-w-0 flex-1 text-[0.65rem] leading-snug font-semibold tracking-[0.16em] text-slate-500 uppercase sm:text-xs sm:tracking-[0.24em] dark:text-slate-300">
            {label}
          </p>
          <span
            className={cn(
              'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[0.7rem] font-bold',
              accent.badge
            )}
            aria-hidden="true"
          >
            {accent.letter}
          </span>
        </div>

        <p className="relative mt-2.5 text-2xl font-semibold tracking-tight text-slate-950 sm:mt-3 sm:text-3xl dark:text-slate-50">
          {value}
        </p>

        {hint ? (
          <p className="relative mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            {hint}
          </p>
        ) : null}
      </div>
    </div>
  )
}

const REPLAY_TONES = [
  '#10b981',
  '#f43f5e',
  '#3b82f6',
  '#f59e0b',
  '#8b5cf6',
  '#06b6d4',
] as const

function SteamLevelRing({
  level,
  progressPercent,
  label,
}: {
  level: number
  progressPercent?: number | null
  label: string
}) {
  const progress = Math.min(100, Math.max(0, progressPercent ?? 0))
  const radius = 18
  const circumference = 2 * Math.PI * radius

  return (
    <span
      className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center"
      title={`${label} ${level}${progressPercent != null ? ` · ${progress}%` : ''}`}
      aria-label={`${label} ${level}`}
    >
      <svg
        viewBox="0 0 44 44"
        className="absolute inset-0 h-full w-full -rotate-90"
        aria-hidden="true"
      >
        <circle cx="22" cy="22" r={radius} fill="#1b2838" />
        <circle
          cx="22"
          cy="22"
          r={radius}
          fill="none"
          stroke="#0f172a"
          strokeWidth="4"
          opacity="0.55"
        />
        <circle
          cx="22"
          cy="22"
          r={radius}
          fill="none"
          stroke="#66c0f4"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - progress / 100)}
        />
      </svg>
      <span className="relative text-sm font-bold text-white tabular-nums">
        {level}
      </span>
    </span>
  )
}

function ReplayRailCard({
  index,
  kicker,
  title,
  icon,
  children,
  className,
  coverImage,
}: {
  index: number
  kicker: string
  title: string
  icon: ReactNode
  children: ReactNode
  className?: string
  coverImage?: string | null
}) {
  const tone = REPLAY_TONES[index % REPLAY_TONES.length]
  const hasCover = Boolean(coverImage)

  return (
    <article
      className={cn(
        'relative flex min-h-[252px] w-[calc(100vw-3.25rem)] flex-none flex-col overflow-hidden rounded-[24px] border border-slate-200/80 bg-white/80 p-5 shadow-[0_10px_28px_-24px_rgba(15,23,42,0.34)] backdrop-blur-sm sm:w-[30rem] lg:w-[32rem] dark:border-white/10 dark:bg-[#17191c] dark:shadow-none',
        className
      )}
    >
      {coverImage ? (
        <>
          <img
            src={coverImage}
            alt=""
            aria-hidden="true"
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/70 to-slate-950/25"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-slate-950/45 to-transparent"
          />
        </>
      ) : null}
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute -top-16 -right-14 h-40 w-40 rounded-full blur-2xl',
          hasCover ? 'opacity-20' : 'opacity-[0.11]'
        )}
        style={{ backgroundColor: tone }}
      />
      <div className="relative flex items-center justify-between gap-3">
        <span
          className="inline-flex items-center gap-2 text-[0.66rem] font-semibold tracking-[0.22em] uppercase"
          style={{ color: tone }}
        >
          {icon}
          {kicker}
        </span>
        <span
          className={cn(
            'font-mono text-[0.62rem]',
            hasCover ? 'text-white/60' : 'text-slate-400 dark:text-slate-500'
          )}
        >
          {String(index + 1).padStart(2, '0')}
        </span>
      </div>
      <h3
        className={cn(
          'relative mt-3 text-2xl leading-tight font-semibold tracking-tight',
          hasCover ? 'text-white' : 'text-slate-950 dark:text-slate-50'
        )}
      >
        {title}
      </h3>
      <div className="relative mt-auto pt-4">{children}</div>
    </article>
  )
}

function HighlightRail({ cards }: { cards: ReactNode[] }) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const railViewportRef = useRef<HTMLDivElement | null>(null)
  const railTrackRef = useRef<HTMLDivElement | null>(null)
  const railOffsetRef = useRef(0)
  const railLoopWidthRef = useRef(0)
  const railLastFrameTimeRef = useRef<number | null>(null)
  const railDragStateRef = useRef<FeaturedRailDragState | null>(null)
  const railHoveredRef = useRef(false)
  const railFocusedRef = useRef(false)
  const railVisibleRef = useRef(true)
  const documentVisibleRef = useRef(
    typeof document === 'undefined' || document.visibilityState === 'visible'
  )
  const suppressClickRef = useRef(false)
  const [isDraggingRail, setIsDraggingRail] = useState(false)

  useEffect(() => {
    const railTrackNode = railTrackRef.current
    const railViewportNode = railViewportRef.current
    if (!railTrackNode || !railViewportNode) return

    let frameId = 0
    let resizeFrameId = 0

    const applyRailOffset = () => {
      railTrackNode.style.transform = `translate3d(${railOffsetRef.current}px, 0, 0)`
    }

    const syncLoopWidth = () => {
      window.cancelAnimationFrame(resizeFrameId)
      resizeFrameId = window.requestAnimationFrame(() => {
        const loopWidth = railTrackNode.scrollWidth / 2
        railLoopWidthRef.current = loopWidth
        railOffsetRef.current = normalizeRailOffset(
          railOffsetRef.current,
          loopWidth
        )
        applyRailOffset()
      })
    }

    const tick = (timestamp: number) => {
      const previousTimestamp = railLastFrameTimeRef.current
      railLastFrameTimeRef.current = timestamp

      if (
        previousTimestamp != null &&
        !shouldReduceMotion &&
        !railDragStateRef.current &&
        railVisibleRef.current &&
        documentVisibleRef.current &&
        !railHoveredRef.current &&
        !railFocusedRef.current
      ) {
        const loopWidth = railLoopWidthRef.current
        const speedMultiplier =
          FEATURED_RAIL_FIXED_SPEED_PERCENT / FEATURED_RAIL_DEFAULT_SPEED_PERCENT
        const distancePerMs =
          loopWidth / (FEATURED_RAIL_BASE_DURATION_SECONDS * 1000)
        const deltaMs = timestamp - previousTimestamp

        railOffsetRef.current = normalizeRailOffset(
          railOffsetRef.current - distancePerMs * speedMultiplier * deltaMs,
          loopWidth
        )
        applyRailOffset()
      }

      frameId = window.requestAnimationFrame(tick)
    }

    syncLoopWidth()
    frameId = window.requestAnimationFrame(tick)

    const resizeObserver =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(syncLoopWidth)

    const syncDocumentVisibility = () => {
      documentVisibleRef.current = document.visibilityState === 'visible'
      railLastFrameTimeRef.current = null
    }

    const visibilityObserver =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            ([entry]) => {
              railVisibleRef.current = Boolean(entry?.isIntersecting)
              railLastFrameTimeRef.current = null
            },
            { threshold: 0.01 }
          )

    resizeObserver?.observe(railTrackNode)
    visibilityObserver?.observe(railViewportNode)
    window.addEventListener('load', syncLoopWidth)
    document.addEventListener('visibilitychange', syncDocumentVisibility)

    return () => {
      window.cancelAnimationFrame(frameId)
      window.cancelAnimationFrame(resizeFrameId)
      resizeObserver?.disconnect()
      visibilityObserver?.disconnect()
      window.removeEventListener('load', syncLoopWidth)
      document.removeEventListener('visibilitychange', syncDocumentVisibility)
    }
  }, [shouldReduceMotion])

  const pauseRailForInteraction = () => {
    railLastFrameTimeRef.current = null
  }

  const handleRailFocusCapture = () => {
    railFocusedRef.current = true
    pauseRailForInteraction()
  }

  const handleRailBlurCapture = (event: ReactFocusEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
    railFocusedRef.current = false
    pauseRailForInteraction()
  }

  const handleRailPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return

    railDragStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startOffset: railOffsetRef.current,
      hasDragged: false,
    }
    railLastFrameTimeRef.current = null
    // Capture only after a real drag. Capturing on pointerdown retargets the
    // subsequent click to the rail viewport, which makes buttons and links
    // inside the cards unclickable.
  }

  const handleRailPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const dragState = railDragStateRef.current
    if (!dragState || dragState.pointerId !== event.pointerId) return

    const deltaX = event.clientX - dragState.startX
    const loopWidth = railLoopWidthRef.current

    if (Math.abs(deltaX) > FEATURED_RAIL_DRAG_CLICK_THRESHOLD) {
      if (!dragState.hasDragged) {
        dragState.hasDragged = true
        suppressClickRef.current = true
        setIsDraggingRail(true)
        event.currentTarget.setPointerCapture(event.pointerId)
      }
    }

    railOffsetRef.current = normalizeRailOffset(
      dragState.startOffset + deltaX,
      loopWidth
    )

    if (railTrackRef.current) {
      railTrackRef.current.style.transform = `translate3d(${railOffsetRef.current}px, 0, 0)`
    }

    if (dragState.hasDragged) event.preventDefault()
  }

  const finishRailDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const dragState = railDragStateRef.current
    if (!dragState || dragState.pointerId !== event.pointerId) return

    if (dragState.hasDragged) {
      suppressClickRef.current = true
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 160)
    }

    railDragStateRef.current = null
    railLastFrameTimeRef.current = null
    setIsDraggingRail(false)

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const handleRailClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!suppressClickRef.current) return

    event.preventDefault()
    event.stopPropagation()
    suppressClickRef.current = false
  }

  return (
    <div className="relative">
      <div
        ref={railViewportRef}
        className={cn(
          'relative cursor-grab touch-pan-y overflow-hidden select-none',
          isDraggingRail && 'cursor-grabbing'
        )}
        onClickCapture={handleRailClickCapture}
        onBlurCapture={handleRailBlurCapture}
        onDragStart={(event) => event.preventDefault()}
        onFocusCapture={handleRailFocusCapture}
        onPointerCancel={finishRailDrag}
        onPointerDown={handleRailPointerDown}
        onPointerEnter={() => {
          railHoveredRef.current = true
          pauseRailForInteraction()
        }}
        onPointerLeave={() => {
          railHoveredRef.current = false
          pauseRailForInteraction()
        }}
        onPointerMove={handleRailPointerMove}
        onPointerUp={finishRailDrag}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 z-20 w-8 sm:w-12 lg:w-16"
          style={{
            background:
              'linear-gradient(90deg, var(--page-background) 0%, transparent 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 z-20 w-8 sm:w-12 lg:w-16"
          style={{
            background:
              'linear-gradient(270deg, var(--page-background) 0%, transparent 100%)',
          }}
        />

        <div
          ref={railTrackRef}
          className="flex w-max items-stretch will-change-transform"
        >
          <HighlightRailSegment cards={cards} />
          <HighlightRailSegment cards={cards} ariaHidden />
        </div>
      </div>
    </div>
  )
}

function HighlightRailSegment({
  cards,
  ariaHidden,
}: {
  cards: ReactNode[]
  ariaHidden?: boolean
}) {
  return (
    <div
      aria-hidden={ariaHidden}
      className="flex shrink-0 gap-3.5 pl-5 sm:gap-4 sm:pl-6 lg:pl-8"
    >
      {cards.map((card, index) => (
        <div
          key={`${ariaHidden ? 'ghost' : 'live'}-${index}`}
          className="flex shrink-0"
        >
          {card}
        </div>
      ))}
      <div aria-hidden="true" className="w-px shrink-0" />
    </div>
  )
}

function GameListItem({
  game,
  displayName,
  locale,
  playtimeShortLabel,
  recentPlaytimeLabel,
  openStoreLabel,
}: {
  game: SteamGame
  displayName: string
  locale: string
  playtimeShortLabel: string
  recentPlaytimeLabel: string
  openStoreLabel: string
}) {
  const achievementProgress = getAchievementProgress(game)
  const hasAchievements = achievementProgress.totalCount > 0
  const isComplete =
    hasAchievements &&
    achievementProgress.unlockedCount >= achievementProgress.totalCount
  const imageUrl = game.headerImage || getSteamLibraryHeaderUrl(game.appid)

  return (
    <a
      href={game.storeUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${openStoreLabel}: ${displayName}`}
      className="group flex min-w-0 items-stretch gap-3 border-b border-slate-200/70 py-3 outline-none first:pt-1 last:border-b-0 dark:border-[#2b2f36]"
    >
      <div className="relative min-h-[5.5rem] w-[38%] max-w-[12rem] shrink-0 self-stretch overflow-hidden rounded-[0.9rem] bg-[linear-gradient(135deg,#0f172a_0%,#334155_48%,#0f766e_100%)] shadow-[0_8px_22px_-18px_rgba(15,23,42,0.38)] transition duration-300 group-hover:brightness-105 group-focus-visible:ring-2 group-focus-visible:ring-emerald-500 dark:shadow-none">
        <span className="absolute inset-0 flex items-center justify-center px-2 text-center text-[0.68rem] font-semibold text-white/80">
          {displayName}
        </span>
        <img
          src={imageUrl}
          alt={displayName}
          width={616}
          height={353}
          loading="lazy"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-[1.035]"
          onError={(event) => {
            event.currentTarget.style.display = 'none'
          }}
        />
      </div>

      <div className="flex min-h-[6.5rem] min-w-0 flex-1 flex-col py-0.5">
        <h3 className="line-clamp-2 text-[0.98rem] leading-snug font-semibold text-slate-900 transition-colors group-hover:text-emerald-700 dark:text-slate-100 dark:group-hover:text-emerald-300">
          {displayName}
        </h3>
        {displayName !== game.name ? (
          <p className="mt-0.5 line-clamp-1 text-xs text-slate-500 dark:text-slate-400">
            {game.name}
          </p>
        ) : null}

        <div className="mt-auto mb-auto flex min-w-0 items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2 text-[0.68rem] leading-4 text-slate-600 dark:text-slate-400">
              <span className="truncate font-semibold text-slate-800 dark:text-slate-200">
                {playtimeShortLabel}
              </span>
              <span className="shrink-0 truncate text-slate-500/70 dark:text-slate-400/70">
                {recentPlaytimeLabel}
              </span>
            </div>

            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/10">
              {achievementProgress.widthPercent > 0 ? (
                <div
                  className={cn(
                    'h-full rounded-full',
                    achievementProgress.fillClassName
                  )}
                  style={{ width: `${achievementProgress.widthPercent}%` }}
                />
              ) : null}
            </div>
          </div>

          <div
            className="flex w-[3.75rem] shrink-0 flex-col items-center justify-end gap-0.5 text-[0.72rem] leading-4 font-semibold text-slate-700 tabular-nums dark:text-slate-200"
            title={
              hasAchievements
                ? `${achievementProgress.unlockedCount} / ${achievementProgress.totalCount}`
                : undefined
            }
            aria-label={
              hasAchievements
                ? `${achievementProgress.unlockedCount} / ${achievementProgress.totalCount}`
                : undefined
            }
          >
            <span className="flex h-8 items-center justify-center">
              {isComplete ? <GameAchievementMedal /> : null}
            </span>
            <span>
              {hasAchievements
                ? `${formatInteger(achievementProgress.unlockedCount, locale)} / ${formatInteger(achievementProgress.totalCount, locale)}`
                : '— / —'}
            </span>
          </div>
        </div>
      </div>
    </a>
  )
}

export function Games() {
  const { t, i18n } = useTranslation()
  const title = t('nav.games')
  const description = t('games.description')
  const locale = i18n.language?.startsWith('zh') ? 'zh-CN' : 'en-US'
  const isZh = i18n.language?.startsWith('zh') ?? false
  const [status, setStatus] = useState<LoadStatus>('loading')
  const [dashboard, setDashboard] = useState<SteamDashboard | null>(null)
  const [errorCode, setErrorCode] = useState<string>('')
  const [search, setSearch] = useState('')
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false)
  const [sort, setSort] = useState<GameSort>('playtime')
  const [cardLayout, setCardLayout] = useState<CardLayout>('list')
  const [shelfDepth, setShelfDepth] = useState(true)
  const [currentPage, setCurrentPage] = useState(1)
  const [selectedReplay, setSelectedReplay] = useState<SteamYearReview | null>(
    null
  )
  const searchInputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLElement | null>(null)
  const gameResultsRef = useRef<HTMLDivElement | null>(null)
  const previousListStateRef = useRef<{
    cardLayout: CardLayout
    currentPage: number
  } | null>(null)
  const isSmallScreen = useMediaQuery('(min-width: 640px)')
  const isMediumScreen = useMediaQuery('(min-width: 768px)')
  const isLargeScreen = useMediaQuery('(min-width: 1024px)')
  const isExtraLargeScreen = useMediaQuery('(min-width: 1280px)')
  const columns = isExtraLargeScreen
    ? 6
    : isLargeScreen
      ? 5
      : isMediumScreen
        ? 4
        : isSmallScreen
          ? 3
          : 3
  const itemsPerPage =
    cardLayout === 'list'
      ? GAME_LIBRARY_LIST_ITEMS_PER_PAGE
      : columns * GAME_LIBRARY_ROWS_PER_PAGE

  useEffect(() => {
    if (window.__PRERENDER__) return

    let active = true

    setStatus('loading')
    setErrorCode('')

    fetchSteamDashboard()
      .then((payload) => {
        if (!active) return
        setDashboard(payload)
        setStatus('ready')
      })
      .catch((error) => {
        if (!active) return
        const code =
          error instanceof SteamDashboardError
            ? error.code
            : 'STEAM_REQUEST_FAILED'
        setErrorCode(code)
        setStatus('error')
      })

    return () => {
      active = false
    }
  }, [])

  const deferredSearch = useDeferredValue(search)

  const filteredGames = useMemo(() => {
    const allGames = dashboard?.games ?? []
    const normalizedQuery = deferredSearch.trim().toLocaleLowerCase(locale)

    const nextGames = normalizedQuery
      ? allGames.filter((game) =>
          [game.name, game.nameZh]
            .filter(Boolean)
            .some((name) =>
              name!.toLocaleLowerCase(locale).includes(normalizedQuery)
            )
        )
      : [...allGames]

    nextGames.sort((left, right) => {
      if (sort === 'recent') {
        if (right.recentPlaytimeMinutes !== left.recentPlaytimeMinutes) {
          return right.recentPlaytimeMinutes - left.recentPlaytimeMinutes
        }
        if (right.playtimeMinutes !== left.playtimeMinutes) {
          return right.playtimeMinutes - left.playtimeMinutes
        }
        return getGameDisplayName(left, isZh).localeCompare(
          getGameDisplayName(right, isZh),
          locale
        )
      }

      if (sort === 'achievements') {
        const leftTotal = Number(left.achievementStats?.totalCount) || 0
        const rightTotal = Number(right.achievementStats?.totalCount) || 0
        const leftUnlocked = Number(left.achievementStats?.unlockedCount) || 0
        const rightUnlocked = Number(right.achievementStats?.unlockedCount) || 0
        const leftRatio = leftTotal > 0 ? leftUnlocked / leftTotal : 0
        const rightRatio = rightTotal > 0 ? rightUnlocked / rightTotal : 0
        if (rightRatio !== leftRatio) return rightRatio - leftRatio
        if (rightUnlocked !== leftUnlocked) return rightUnlocked - leftUnlocked
        if (right.playtimeMinutes !== left.playtimeMinutes) {
          return right.playtimeMinutes - left.playtimeMinutes
        }
        return getGameDisplayName(left, isZh).localeCompare(
          getGameDisplayName(right, isZh),
          locale
        )
      }

      if (right.playtimeMinutes !== left.playtimeMinutes) {
        return right.playtimeMinutes - left.playtimeMinutes
      }
      if (right.recentPlaytimeMinutes !== left.recentPlaytimeMinutes) {
        return right.recentPlaytimeMinutes - left.recentPlaytimeMinutes
      }
      return getGameDisplayName(left, isZh).localeCompare(
        getGameDisplayName(right, isZh),
        locale
      )
    })

    return nextGames
  }, [dashboard?.games, deferredSearch, isZh, locale, sort])

  useEffect(() => {
    startTransition(() => {
      setCurrentPage(1)
    })
  }, [deferredSearch, sort])

  useEffect(() => {
    if (!selectedReplay) return

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedReplay(null)
    }
    window.addEventListener('keydown', handleKeyDown)

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [selectedReplay])

  const replayYears = useMemo(() => {
    const list = dashboard?.replays?.length
      ? dashboard.replays
      : dashboard?.replay
        ? [dashboard.replay]
        : []
    return [...list].sort((a, b) => b.year - a.year)
  }, [dashboard?.replay, dashboard?.replays])

  const buildReplayDetailCards = (replay: SteamYearReview): ReactNode[] => {
    const maxMonthHours = Math.max(1, ...replay.months.map((month) => month.hours))
    const platformRows = [
      { label: t('games.replay.windows'), value: replay.platformSharePercent.windows, tone: '#3b82f6' },
      { label: t('games.replay.macos'), value: replay.platformSharePercent.macos, tone: '#f43f5e' },
      { label: t('games.replay.controller'), value: replay.platformSharePercent.controller, tone: '#10b981' },
    ]

    return [
      <ReplayRailCard
        key={`${replay.year}-overview`}
        index={0}
        className="w-full sm:w-full lg:w-full"
        kicker={t('games.replay.overviewKicker')}
        title={`${replay.year} ${t('games.replay.overviewTitle')}`}
        icon={<Sparkles className="h-3.5 w-3.5" />}
      >
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-5xl leading-none font-semibold tracking-tight text-slate-950 tabular-nums dark:text-slate-50">
              {formatInteger(replay.totalSessions, locale)}
            </p>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              {t('games.replay.sessions')}
            </p>
          </div>
          {replay.totalPlaytimeHours !== null ? (
            <div className="text-right">
              <p className="text-2xl font-semibold text-slate-950 tabular-nums dark:text-slate-50">
                {formatInteger(replay.totalPlaytimeHours, locale)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('games.stats.unitHours')}
              </p>
            </div>
          ) : null}
        </div>
        <a
          href={replay.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="group mt-4 inline-flex items-center gap-1.5 border-b border-slate-300 pb-0.5 text-xs font-medium text-slate-600 transition hover:border-slate-900 hover:text-slate-950 dark:border-white/20 dark:text-slate-400 dark:hover:border-white dark:hover:text-white"
        >
          <ExternalLink className="h-3.5 w-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          {t('games.replay.openOriginal')}
        </a>
      </ReplayRailCard>,

      <ReplayRailCard
        key={`${replay.year}-games`}
        index={1}
        className="w-full sm:w-full lg:w-full"
        kicker={t('games.replay.topGamesKicker')}
        title={t('games.replay.topGamesTitle')}
        icon={<Gamepad2 className="h-3.5 w-3.5" />}
      >
        <div className="space-y-2">
          {replay.games.slice(0, 5).map((game) => (
            <div key={game.appid} className="flex items-center gap-3">
              <span className="w-4 shrink-0 font-mono text-xs text-slate-400 tabular-nums dark:text-slate-500">
                {game.rank}
              </span>
              <a
                href={`https://store.steampowered.com/app/${game.appid}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 flex-1 truncate text-sm font-medium text-slate-700 transition hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
              >
                {game.name}
              </a>
              <span className="shrink-0 text-sm font-semibold text-slate-950 tabular-nums dark:text-slate-50">
                {game.sharePercent}%
              </span>
            </div>
          ))}
        </div>
      </ReplayRailCard>,

      <ReplayRailCard
        key={`${replay.year}-achievements`}
        index={2}
        className="w-full sm:w-full lg:w-full"
        kicker={t('games.replay.achievementsKicker')}
        title={t('games.replay.achievementsTitle')}
        icon={<Trophy className="h-3.5 w-3.5" />}
      >
        <div className="grid grid-cols-3 gap-3">
          {[
            { value: replay.achievements.unlocked, label: t('games.replay.unlocked') },
            { value: replay.achievements.rare, label: t('games.replay.rare') },
            { value: replay.achievements.games, label: t('games.replay.achievementGames') },
          ].map((item) => (
            <div key={item.label}>
              <p className="text-3xl leading-none font-semibold text-slate-950 tabular-nums dark:text-slate-50">
                {formatInteger(item.value, locale)}
              </p>
              <p className="mt-2 text-[0.7rem] leading-tight text-slate-500 dark:text-slate-400">
                {item.label}
              </p>
            </div>
          ))}
        </div>
      </ReplayRailCard>,

      <ReplayRailCard
        key={`${replay.year}-platforms`}
        index={3}
        className="w-full sm:w-full lg:w-full"
        kicker={t('games.replay.platformKicker')}
        title={t('games.replay.platformTitle')}
        icon={<BarChart3 className="h-3.5 w-3.5" />}
      >
        <div className="space-y-3">
          {platformRows.map((row) => (
            <div key={row.label}>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-300">{row.label}</span>
                <span className="font-semibold text-slate-950 tabular-nums dark:text-slate-50">
                  {row.value}%
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/10">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${row.value}%`, backgroundColor: row.tone }}
                />
              </div>
            </div>
          ))}
        </div>
      </ReplayRailCard>,

      <ReplayRailCard
        key={`${replay.year}-months`}
        index={4}
        className="w-full sm:w-full lg:w-full"
        kicker={t('games.replay.monthKicker')}
        title={t('games.replay.monthTitle')}
        icon={<CalendarDays className="h-3.5 w-3.5" />}
      >
        <div className="flex h-24 items-end gap-1.5">
          {replay.months.map((month) => (
            <div key={month.month} className="group flex h-full flex-1 items-end">
              <div
                className="w-full rounded-t-[4px] bg-slate-900/80 transition group-hover:bg-emerald-500 dark:bg-slate-100/80 dark:group-hover:bg-emerald-400"
                style={{ height: `${Math.max(4, (month.hours / maxMonthHours) * 100)}%` }}
                title={`${month.month}: ${month.hours}h`}
              />
            </div>
          ))}
        </div>
        <div className="mt-2 flex justify-between font-mono text-[0.62rem] text-slate-400 dark:text-slate-500">
          <span>01</span>
          <span>12</span>
        </div>
      </ReplayRailCard>,

      <ReplayRailCard
        key={`${replay.year}-community`}
        index={5}
        className="w-full sm:w-full lg:w-full"
        kicker={t('games.replay.communityKicker')}
        title={t('games.replay.communityTitle')}
        icon={<Users className="h-3.5 w-3.5" />}
      >
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          {[
            { value: replay.byNumbers.friendsAdded, label: t('games.replay.friends'), icon: <Users className="h-3.5 w-3.5" /> },
            { value: replay.byNumbers.badgesEarned, label: t('games.replay.badges'), icon: <Sparkles className="h-3.5 w-3.5" /> },
            { value: replay.byNumbers.reviewsWritten, label: t('games.replay.reviews'), icon: <MessageSquareText className="h-3.5 w-3.5" /> },
            { value: replay.byNumbers.giftsSent, label: t('games.replay.gifts'), icon: <Gift className="h-3.5 w-3.5" /> },
            { value: replay.byNumbers.workshopSubscriptions, label: t('games.replay.workshop'), icon: <Gamepad2 className="h-3.5 w-3.5" /> },
          ].map((item) => (
            <div key={item.label} className="flex items-center gap-2">
              <span className="text-slate-400 dark:text-slate-500">{item.icon}</span>
              <span className="text-sm font-semibold text-slate-950 tabular-nums dark:text-slate-50">
                {formatInteger(item.value, locale)}
              </span>
              <span className="min-w-0 truncate text-xs text-slate-500 dark:text-slate-400">
                {item.label}
              </span>
            </div>
          ))}
        </div>
      </ReplayRailCard>,
    ]
  }

  const replayYearCards = useMemo(
    () =>
      replayYears.map((replay, index) => {
        const topGame = replay.games[0]

        return (
          <ReplayRailCard
            key={replay.year}
            index={index}
            coverImage={topGame?.headerImage}
            kicker={t('games.replay.yearKicker')}
            title={`${replay.year} ${t('games.replay.yearTitle')}`}
            icon={<CalendarDays className="h-3.5 w-3.5" />}
          >
            <div className="space-y-3">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="text-4xl leading-none font-semibold tracking-tight text-white tabular-nums">
                    {formatInteger(replay.totalSessions, locale)}
                  </p>
                  <p className="mt-1 text-xs text-white/70">
                    {t('games.replay.sessions')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedReplay(replay)}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/50 bg-white/95 px-3 text-xs font-semibold text-slate-950 transition hover:-translate-y-0.5 hover:bg-white active:translate-y-0"
                >
                  {t('games.replay.viewDetails')}
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
              </div>
              {topGame ? (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[0.68rem] font-medium text-white/80 backdrop-blur-sm">
                  <span className="font-mono text-white/60">#1</span>
                  <span>{topGame.sharePercent}%</span>
                </div>
              ) : null}
              <a
                href={replay.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group inline-flex items-center gap-1.5 border-b border-white/40 pb-0.5 text-xs font-medium text-white/80 transition hover:border-white hover:text-white"
              >
                {t('games.replay.openOriginal')}
              </a>
            </div>
          </ReplayRailCard>
        )
      }),
    [replayYears, t, locale]
  )

  const totalPages = Math.max(1, Math.ceil(filteredGames.length / itemsPerPage))
  const hasSearch = search.trim().length > 0
  const isMobileSearchVisible = isMobileSearchOpen || hasSearch
  const searchInputId = 'games-library-search'
  const depthToggle =
    cardLayout === 'grid' ? (
      <button
        type="button"
        aria-pressed={shelfDepth}
        aria-label={
          shelfDepth
            ? t('games.layout.flat')
            : t('games.layout.depth3d')
        }
        title={
          shelfDepth
            ? t('games.layout.flat')
            : t('games.layout.depth3d')
        }
        onClick={() => setShelfDepth((current) => !current)}
        className={cn(
          'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500',
          shelfDepth
            ? 'border-slate-200 bg-slate-900 text-white dark:border-[#3a3f48] dark:bg-slate-100 dark:text-slate-900'
            : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-700 dark:border-[#2b2f36] dark:bg-[#101215] dark:text-slate-400 dark:hover:text-slate-200'
        )}
      >
        <Box className="h-4 w-4" aria-hidden="true" />
      </button>
    ) : null

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages)
    }
  }, [currentPage, totalPages])

  useEffect(() => {
    if (window.__PRERENDER__) return

    const previousState = previousListStateRef.current
    previousListStateRef.current = { cardLayout, currentPage }
    if (cardLayout !== 'list') return

    if (
      !previousState ||
      (previousState.cardLayout === cardLayout &&
        previousState.currentPage === currentPage)
    ) {
      return
    }

    listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [cardLayout, currentPage])

  useEffect(() => {
    if (!isMobileSearchOpen) return

    const frameId = requestAnimationFrame(() => {
      searchInputRef.current?.focus()
    })

    return () => {
      cancelAnimationFrame(frameId)
    }
  }, [isMobileSearchOpen])

  const visibleGames = filteredGames.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  )

  const shelfItems = useMemo<GameShelfItem[]>(
    () =>
      visibleGames.map((game) => {
        const displayName = getGameDisplayName(game, isZh)
        const progress = getAchievementProgress(game)
        const statusLabel =
          game.playtimeMinutes <= 0
            ? t('games.library.neverPlayed')
            : game.recentPlaytimeMinutes > 0
              ? t('games.library.recentPlaytime', {
                  hours: formatHours(game.recentPlaytimeMinutes, locale),
                })
              : null

        return {
          id: game.appid,
          name: displayName,
          originalName: displayName !== game.name ? game.name : undefined,
          coverUrl: getSteamLibraryCoverUrl(game.appid),
          storeUrl: game.storeUrl,
          playtimeLabel: t('games.library.playtime', {
            hours: formatHours(game.playtimeMinutes, locale),
          }),
          recentLabel: t('games.library.recentPlaytimeShort', {
            hours: formatHours(game.recentPlaytimeMinutes, locale),
          }),
          achievementsLabel: formatAchievementValue(game.achievementStats, locale),
          achievementPercent: Math.round(progress.ratio * 100),
          hasAchievements: progress.totalCount > 0,
          statusLabel,
        }
      }),
    [visibleGames, isZh, locale, t]
  )

  const errorMessage = (() => {
    switch (errorCode) {
      case 'STEAM_MISSING_CONFIG':
        return t('games.errors.missingConfig')
      case 'STEAM_AUTH_FAILED':
        return t('games.errors.authFailed')
      case 'STEAM_NETWORK_ERROR':
      case 'STEAM_UPSTREAM_ERROR':
        return t('games.errors.network')
      default:
        return t('games.errors.generic')
    }
  })()

  const shelfLabels = {
    openDetail: t('games.shelf.openDetail'),
    close: t('games.shelf.close'),
    detailLabel: t('games.shelf.detailLabel'),
    lifetimeLabel: t('games.stats.totalHours'),
    recentLabel: t('games.stats.recentHours'),
    achievementsLabel: t('games.stats.totalAchievements'),
    achievementMissingLabel: t('games.library.achievementMissing'),
    openStoreLabel: t('games.actions.openStore'),
  }

  const sortOptions: Array<{ value: GameSort; label: string }> = [
    { value: 'playtime', label: t('games.sort.playtime') },
    { value: 'recent', label: t('games.sort.recent') },
    { value: 'achievements', label: t('games.sort.achievements') },
  ]

  const handleLayoutChange = (layout: CardLayout) => {
    setCardLayout(layout)
    setCurrentPage(1)
  }

  return (
    <>
      <Seo title={title} description={description} />

      <div className="overflow-x-hidden">
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:py-10">
          <section className="relative overflow-hidden rounded-[30px] border border-slate-200/70 bg-white/82 p-5 shadow-[0_10px_28px_-24px_rgba(15,23,42,0.34)] backdrop-blur-xl sm:p-6 dark:border-0 dark:bg-[#17191c] dark:shadow-none">
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(320px,0.95fr)] lg:items-stretch">
              <div className="flex min-w-0 flex-col justify-between gap-6">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                  <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-[22px] bg-slate-100 shadow-[0_8px_20px_-18px_rgba(15,23,42,0.3)] ring-1 ring-slate-200/80 sm:h-24 sm:w-24 dark:bg-[#101215] dark:shadow-none dark:ring-white/10">
                    <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-px bg-white/70 dark:bg-white/20" />
                    {dashboard?.profile.avatarUrl ? (
                      <img
                        src={dashboard.profile.avatarGifUrl || dashboard.profile.avatarUrl}
                        alt={dashboard.profile.personaName}
                        width={96}
                        height={96}
                        loading="eager"
                        decoding="async"
                        className={cn(
                          'h-full w-full object-cover',
                          !dashboard.profile.avatarGifUrl && 'steam-avatar-live'
                        )}
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-emerald-600 text-2xl font-semibold text-white">
                        M
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <h1 className="text-4xl leading-none font-semibold tracking-tight text-slate-950 sm:text-5xl dark:text-slate-50">
                      {dashboard
                        ? t('games.hero.title', {
                            name: dashboard.profile.personaName,
                          })
                        : title}
                    </h1>
                    {dashboard ? (
                      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400">
                        {dashboard.profile.level != null ? (
                          <SteamLevelRing
                            level={dashboard.profile.level}
                            progressPercent={dashboard.profile.levelProgress}
                            label={t('games.profile.level')}
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <a
                    href={dashboard?.profile.profileUrl || '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(
                      'group inline-flex h-10 items-center gap-2 rounded-[12px] border px-3 text-sm font-semibold transition duration-200 hover:-translate-y-0.5 active:translate-y-0',
                      dashboard
                        ? 'border-slate-900/80 bg-[linear-gradient(180deg,#1e293b_0%,#0f172a_100%)] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_8px_16px_-10px_rgba(15,23,42,0.8)] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_12px_20px_-12px_rgba(15,23,42,0.9)] dark:border-white/80 dark:bg-[linear-gradient(180deg,#f8fafc_0%,#e2e8f0_100%)] dark:text-slate-950 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_8px_16px_-10px_rgba(0,0,0,0.7)]'
                        : 'pointer-events-none border-slate-200 bg-slate-100 text-slate-400 dark:border-white/10 dark:bg-[#23262c] dark:text-slate-500'
                    )}
                  >
                    <ExternalLink className="h-4 w-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                    {t('games.profile.openProfile')}
                  </a>

                  <a
                    href={dashboard?.profile.reviewsUrl || '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(
                      'group inline-flex h-10 items-center gap-2 rounded-[12px] border px-3 text-sm font-semibold transition duration-200 hover:-translate-y-0.5 active:translate-y-0',
                      dashboard
                        ? 'border-slate-200/90 bg-[linear-gradient(180deg,#ffffff_0%,#f1f5f9_100%)] text-slate-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_8px_16px_-12px_rgba(15,23,42,0.35)] hover:border-slate-300 hover:shadow-[inset_0_1px_0_rgba(255,255,255,1),0_12px_20px_-12px_rgba(15,23,42,0.45)] dark:border-white/10 dark:bg-[linear-gradient(180deg,#1b1f25_0%,#101215_100%)] dark:text-slate-100 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_8px_16px_-12px_rgba(0,0,0,0.8)]'
                        : 'pointer-events-none border-slate-200/80 bg-slate-100 text-slate-400 dark:border-white/10 dark:bg-[#17191c] dark:text-slate-500'
                    )}
                  >
                    <ExternalLink className="h-4 w-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                    {t('games.profile.openReviews')}
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                <StatTile
                  accentIndex={0}
                  label={t('games.stats.totalGames')}
                  value={formatInteger(
                    dashboard?.summary.gameCount ?? 0,
                    locale
                  )}
                  icon={<Gamepad2 className="h-20 w-20" />}
                />
                <StatTile
                  accentIndex={1}
                  label={t('games.stats.totalHours')}
                  value={`${formatHours(
                    dashboard?.summary.totalMinutes ?? 0,
                    locale
                  )} ${t('games.stats.unitHours')}`}
                  icon={<Clock3 className="h-20 w-20" />}
                />
                <StatTile
                  accentIndex={2}
                  label={t('games.stats.recentHours')}
                  value={`${formatHours(
                    dashboard?.summary.totalRecentMinutes ?? 0,
                    locale
                  )} ${t('games.stats.unitHours')}`}
                  icon={<TimerReset className="h-20 w-20" />}
                />
                <StatTile
                  accentIndex={3}
                  label={t('games.stats.totalAchievements')}
                  value={formatInteger(
                    dashboard?.summary.totalUnlockedAchievements ?? 0,
                    locale
                  )}
                  icon={<Trophy className="h-20 w-20" />}
                />
              </div>
            </div>
          </section>

          {status === 'loading' ? (
            <div className="mt-8 flex justify-center">
              <LoadingCat />
            </div>
          ) : null}

          {status === 'error' ? (
            <section className="mt-8 rounded-[28px] border border-rose-200/70 bg-rose-50/90 p-6 shadow-[0_10px_28px_-24px_rgba(15,23,42,0.34)] dark:border-0 dark:bg-rose-950/30 dark:shadow-none">
              <h2 className="text-xl font-semibold text-rose-950 dark:text-rose-100">
                {t('games.empty.title')}
              </h2>
              <p className="mt-3 max-w-3xl leading-relaxed text-rose-900/90 dark:text-rose-100/80">
                {errorMessage}
              </p>
            </section>
          ) : null}

          {status === 'ready' && dashboard ? (
            <>
              <section className="relative left-1/2 mt-10 w-screen -translate-x-1/2">
                <div className="mb-5 flex items-end justify-between gap-4 px-4 sm:px-6">
                  <div>
                    <h2 className="text-3xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">
                      {t('games.replay.title')}
                    </h2>
                  </div>
                </div>

                {replayYearCards.length > 0 ? (
                  <HighlightRail cards={replayYearCards} />
                ) : (
                  <div className="rounded-[28px] border border-slate-200/70 bg-white/80 p-6 text-sm text-slate-600 shadow-[0_10px_28px_-24px_rgba(15,23,42,0.34)] dark:border-0 dark:bg-[#17191c] dark:text-slate-400 dark:shadow-none">
                    {t('games.replay.noData')}
                  </div>
                )}
              </section>

              <section
                ref={listRef}
                className="mt-10 scroll-mt-28"
              >
                <div className="relative">
                  <div className="hidden min-w-0 items-center gap-4 sm:flex">
                    <h2 className="shrink-0 text-3xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">
                      {t('games.library.title')}
                    </h2>

                    <div className="flex min-w-0 flex-1 items-center justify-end gap-2.5">
                      {depthToggle}

                      <LibrarySearchField
                        value={search}
                        onValueChange={setSearch}
                        placeholder={t('games.library.searchPlaceholder')}
                        clearLabel={t('games.library.clearSearch')}
                        className="max-w-[15rem]"
                      />

                      <SelectMenu
                        value={sort}
                        options={sortOptions}
                        onValueChange={setSort}
                        label={t('games.library.sortLabel')}
                        ariaLabel={t('games.library.sortLabel')}
                        className="shrink-0"
                        containerClassName="h-11 gap-1.5 rounded-[1.1rem] px-3 pr-2.5 sm:gap-2 sm:px-3.5 sm:pr-3"
                        labelClassName="hidden sm:inline"
                        buttonClassName="max-w-[6.8rem] gap-1 text-sm"
                        menuClassName="w-52 max-w-[calc(100vw-2rem)]"
                      />

                      <SegmentedToggle
                        value={cardLayout}
                        onValueChange={handleLayoutChange}
                        ariaLabel={t('games.layout.label')}
                        size="sm"
                        className="shrink-0"
                        buttonClassName="h-8 w-8 px-0"
                        items={[
                          {
                            value: 'grid',
                            ariaLabel: t('games.layout.grid'),
                            tooltip: t('games.layout.grid'),
                            content: (
                              <RiGalleryView2
                                className="h-4 w-4"
                                aria-hidden="true"
                              />
                            ),
                          },
                          {
                            value: 'list',
                            ariaLabel: t('games.layout.list'),
                            tooltip: t('games.layout.list'),
                            content: (
                              <LuList className="h-4 w-4" aria-hidden="true" />
                            ),
                          },
                        ]}
                      />

                    </div>
                  </div>

                  <div className="relative z-20 min-h-11 sm:hidden">
                    <div
                      className={cn(
                        'flex items-center justify-between gap-2 transition duration-200',
                        isMobileSearchVisible
                          ? 'pointer-events-none translate-x-3 opacity-0'
                          : 'translate-x-0 opacity-100'
                      )}
                    >
                      <h2 className="min-w-0 flex-1 text-2xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">
                        {t('games.library.title')}
                      </h2>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {depthToggle}

                        <LibrarySearchTrigger
                          onClick={() => setIsMobileSearchOpen(true)}
                          controls={searchInputId}
                          expanded={isMobileSearchVisible}
                          ariaLabel={t('games.library.searchToggle')}
                        />

                        <SelectMenu
                          value={sort}
                          options={sortOptions}
                          onValueChange={setSort}
                          label={t('games.library.sortLabel')}
                          ariaLabel={t('games.library.sortLabel')}
                          className="shrink-0"
                          containerClassName="h-10 gap-1 rounded-[1.1rem] px-2.5 pr-2"
                          labelClassName="hidden"
                          buttonClassName="max-w-[5.25rem] gap-1 text-sm"
                          menuClassName="w-52 max-w-[calc(100vw-2rem)]"
                        />

                        <SegmentedToggle
                          value={cardLayout}
                          onValueChange={handleLayoutChange}
                          ariaLabel={t('games.layout.label')}
                          size="sm"
                          className="shrink-0"
                          buttonClassName="h-8 w-8 px-0"
                          items={[
                            {
                              value: 'grid',
                              ariaLabel: t('games.layout.grid'),
                              tooltip: t('games.layout.grid'),
                              content: (
                                <RiGalleryView2
                                  className="h-4 w-4"
                                  aria-hidden="true"
                                />
                              ),
                            },
                            {
                              value: 'list',
                              ariaLabel: t('games.layout.list'),
                              tooltip: t('games.layout.list'),
                              content: (
                                <LuList
                                  className="h-4 w-4"
                                  aria-hidden="true"
                                />
                              ),
                            },
                          ]}
                        />

                      </div>
                    </div>

                    <LibrarySearchMobileField
                      id={searchInputId}
                      value={search}
                      onValueChange={setSearch}
                      onBlur={() => {
                        if (!search) setIsMobileSearchOpen(false)
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== 'Escape') return

                        if (search) {
                          setSearch('')
                          return
                        }

                        setIsMobileSearchOpen(false)
                      }}
                      onClear={() => {
                        setSearch('')
                        setIsMobileSearchOpen(false)
                      }}
                      visible={isMobileSearchVisible}
                      placeholder={t('games.library.searchPlaceholder')}
                      clearLabel={t('games.library.clearSearch')}
                      closeLabel={t('games.library.closeSearch')}
                      inputRef={searchInputRef}
                    />
                  </div>

                  <p
                    className={cn(
                      'mt-2 text-sm text-slate-600 dark:text-slate-400',
                      isMobileSearchVisible ? 'hidden sm:block' : 'block'
                    )}
                  >
                    {t('games.library.showing', {
                      shown: formatInteger(visibleGames.length, locale),
                      total: formatInteger(filteredGames.length, locale),
                    })}
                  </p>
                </div>

                {visibleGames.length > 0 ? (
                  cardLayout === 'grid' ? (
                    <GameShelf
                      items={shelfItems}
                      labels={shelfLabels}
                      rootRef={gameResultsRef}
                      flat={!shelfDepth}
                      className="mt-4 grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-3.5 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
                    />
                  ) : (
                    <div ref={gameResultsRef} className="mt-4 space-y-0">
                      {visibleGames.map((game) => (
                        <GameListItem
                          key={game.appid}
                          game={game}
                          displayName={getGameDisplayName(game, isZh)}
                          locale={locale}
                          playtimeShortLabel={`${formatHours(game.playtimeMinutes, locale)} h`}
                          recentPlaytimeLabel={t(
                            'games.library.recentPlaytimeShort',
                            {
                              hours: formatHours(
                                game.recentPlaytimeMinutes,
                                locale
                              ),
                            }
                          )}
                          openStoreLabel={t('games.actions.openStore')}
                        />
                      ))}
                    </div>
                  )
                ) : (
                  <div className="mt-6 rounded-[24px] border border-slate-200/70 bg-slate-50/80 p-8 text-center text-sm text-slate-600 shadow-[0_10px_28px_-24px_rgba(15,23,42,0.34)] dark:border-0 dark:bg-[#17191c] dark:text-slate-400 dark:shadow-none">
                    {t('games.library.noResults')}
                  </div>
                )}

                <Pagination
                  currentPage={currentPage}
                  totalPages={totalPages}
                  onPageChange={setCurrentPage}
                  contentRef={gameResultsRef}
                />
              </section>
            </>
          ) : null}
        </div>
      </div>

      {selectedReplay ? (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedReplay(null)
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${selectedReplay.year} ${t('games.replay.title')}`}
            className="relative flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[#111316]"
          >
            <div className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200/80 px-5 py-4 dark:border-white/10">
              <div>
                <p className="text-[0.66rem] font-semibold tracking-[0.22em] text-slate-400 uppercase">
                  {t('games.replay.title')}
                </p>
                <h2 className="mt-1 text-xl font-semibold text-slate-950 dark:text-slate-50">
                  {selectedReplay.year}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReplay(null)}
                aria-label={t('games.replay.close')}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-600 transition hover:bg-slate-200 dark:bg-white/10 dark:text-slate-300 dark:hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-y-auto p-4 sm:p-5">
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {buildReplayDetailCards(selectedReplay).map((card) => card)}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
