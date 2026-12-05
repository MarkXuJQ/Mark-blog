import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { SearchTriggerInput } from '@/components/search/SearchTriggerInput'
import { Card } from '@/components/ui/Card'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/classNames'
import { getImageUrl } from '@/lib/image'
import {
  SOCIAL_LINKS,
  TRAVELLINGS_URL,
  type SocialLinkId,
} from '@/lib/links/socialLinks'
import { widgetCardClass } from '@/lib/styles'
import { Link } from 'react-router-dom'
import { Clock, FileText, Activity, Layers } from 'lucide-react'
import { LuGithub, LuHammer, LuWholeWord } from 'react-icons/lu'
import {
  RiBilibiliLine,
  RiLinksLine,
  RiSubwayFill,
  RiTwitterXFill,
  RiZhihuFill,
} from 'react-icons/ri'
import type { BlogPostSummary } from '@/lib/content/posts'

// --- Social Links ---
type SidebarSocialLinkId = Extract<
  SocialLinkId,
  'github' | 'bilibili' | 'twitter' | 'zhihu'
>

const SOCIAL_ICONS: Record<SidebarSocialLinkId, ReactNode> = {
  github: <LuGithub size={20} aria-hidden="true" />,
  bilibili: <RiBilibiliLine size={20} aria-hidden="true" />,
  twitter: <RiTwitterXFill size={20} aria-hidden="true" />,
  zhihu: <RiZhihuFill size={20} aria-hidden="true" />,
}

const STATIC_SOCIAL_LINKS = (
  ['github', 'bilibili', 'twitter', 'zhihu'] as const
).map((id) => {
  const link = SOCIAL_LINKS.find((item) => item.id === id)
  if (!link) throw new Error(`Missing social link: ${id}`)
  return { href: link.href, label: link.label, icon: SOCIAL_ICONS[id] }
})
function ProfileContent() {
  const { t, i18n } = useTranslation()
  const signatureOptions = useMemo(
    () => [
      t('blog.sidebar.profile.signature'),
      i18n.language?.startsWith('zh')
        ? '光阴分百份，此周占二分。\n五十二之一，逝水不重温。'
        : 'One of fifty-two, two percent of the year,\nGone with the flow, and never reappear.',
      i18n.language?.startsWith('zh')
        ? '衣沾不足惜\n但使愿无违'
        : 'If my dress is wet, what do I care\nAs long as my wish is fulfilled there.',
    ],
    [i18n.language, t]
  )
  const [signatureIndex, setSignatureIndex] = useState(0)
  const signature =
    signatureOptions[signatureIndex] ?? signatureOptions[0] ?? ''
  const normalizedSignature = (() => {
    if (signature.includes('\n')) return signature

    if (signature.includes('乔装成大神改简历')) {
      return signature.replace('乔装成大神改简历', '\n乔装成大神改简历')
    }

    if (/resume/i.test(signature)) {
      return signature.replace(/resume/gi, '\n$&')
    }

    return signature
  })()
  const signatureLines = normalizedSignature
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

  return (
    <>
      <div className={styles.profileContainer}>
        <div className={styles.profileBackdropImage} aria-hidden="true" />
        <div className={styles.profileTextScrim} aria-hidden="true" />
        <div className={styles.avatarWrapper}>
          <img
            src={getImageUrl('/images/IMG_1766.JPG')}
            alt="Profile Avatar"
            width={96}
            height={96}
            loading="lazy"
            decoding="async"
            className={styles.avatar}
          />
        </div>
        <h3 className={cn(styles.profileName, 'font-brand')}>Mark Xu</h3>
        <button
          type="button"
          className={styles.profileSignatureButton}
          onClick={() => {
            if (signatureOptions.length <= 1) return
            setSignatureIndex((prev) => (prev + 1) % signatureOptions.length)
          }}
          aria-label="切换口号"
        >
          <p className={styles.profileSignature}>
            {signatureLines.map((line, index) => (
              <span key={`${line}-${index}`} className="block">
                {line}
              </span>
            ))}
          </p>
        </button>
      </div>

      <SearchTriggerInput
        placeholder={t('blog.sidebar.search.placeholder')}
        containerClassName="relative -mt-5 mb-7"
      />

      <SocialLinks />
    </>
  )
}

function SocialLinks() {
  const { t } = useTranslation()
  const socialLinks = [
    ...STATIC_SOCIAL_LINKS,
    {
      href: TRAVELLINGS_URL,
      label: t('travellings.aria'),
      icon: <RiSubwayFill size={20} aria-hidden="true" />,
    },
  ]

  return (
    <TooltipProvider delayDuration={120}>
      <div className={styles.socialRow}>
        {socialLinks.map((item) => (
          <Tooltip key={item.href}>
            <TooltipTrigger asChild>
              <a
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.socialBtn}
                aria-label={item.label}
                title={item.label}
              >
                {item.icon}
                <span className="sr-only">{item.label}</span>
              </a>
            </TooltipTrigger>
            <TooltipContent side="top" showArrow className="text-xs">
              {item.label}
            </TooltipContent>
          </Tooltip>
        ))}
      </div>
    </TooltipProvider>
  )
}

// --- Profile Widget (Wrapper for backward compatibility if needed) ---
export function ProfileWidget() {
  return (
    <Card as="aside" className={styles.widgetCard}>
      <ProfileContent />
    </Card>
  )
}

// --- Archive Content (Internal) ---
function ArchiveContent() {
  const { t } = useTranslation()

  return (
    <>
      <Link to="/blog" className={cn(styles.widgetHeader, 'mb-4')}>
        <FileText size={20} className="text-blue-500" />
        <h3 className={styles.widgetTitle}>{t('nav.blog')}</h3>
      </Link>
      <Link to="/archive" className={styles.widgetHeader}>
        <Layers size={20} className="text-blue-500" />
        <h3 className={styles.widgetTitle}>
          {t('blog.sidebar.archive.title')}
        </h3>
      </Link>
    </>
  )
}

function FriendLinksContent() {
  const { i18n } = useTranslation()
  const label = i18n.language?.startsWith('zh') ? '朋友们' : 'Friends'

  return (
    <Link to="/links" className={styles.widgetHeaderLast}>
      <RiLinksLine size={20} className="text-blue-500" />
      <h3 className={styles.widgetTitle}>{label}</h3>
    </Link>
  )
}

// --- Archive Widget (Wrapper) ---
export function ArchiveWidget() {
  return (
    <Card as="aside" className={styles.widgetCard}>
      <ArchiveContent />
    </Card>
  )
}

// --- Quick links shown above site stats when the left sidebar is hidden ---
export function QuickLinksWidget() {
  const { t, i18n } = useTranslation()
  const label = i18n.language?.startsWith('zh') ? '朋友们' : 'Friends'

  return (
    <Card as="aside" className={cn(styles.widgetCard, 'p-3 sm:p-4')}>
      <div className={styles.quickLinkRow}>
        <Link to="/archive" className={styles.quickLinkHeader}>
          <Layers size={18} className="text-blue-500" />
          <h3 className={styles.widgetTitle}>
            {t('blog.sidebar.archive.title')}
          </h3>
        </Link>
        <Link to="/links" className={styles.quickLinkHeader}>
          <RiLinksLine size={18} className="text-blue-500" />
          <h3 className={styles.widgetTitle}>{label}</h3>
        </Link>
      </div>
    </Card>
  )
}

// --- Combined Left Sidebar Widget ---
export function LeftSidebarWidget() {
  return (
    <Card as="aside" className={styles.widgetCard}>
      <ProfileContent />
      <div className="my-6 h-px" aria-hidden="true" />
      <ArchiveContent />
      <FriendLinksContent />
    </Card>
  )
}

// --- Stats Widget ---
interface StatsWidgetProps {
  posts: BlogPostSummary[]
  compact?: boolean
}

type RunningTimeDisplay = 'days' | 'calendar'

const DAY_IN_MS = 1000 * 60 * 60 * 24

function addCalendarYears(date: Date, years: number) {
  const next = new Date(date)
  const day = next.getDate()
  const month = next.getMonth()

  next.setDate(1)
  next.setFullYear(next.getFullYear() + years)
  next.setMonth(month)
  next.setDate(
    Math.min(day, new Date(next.getFullYear(), month + 1, 0).getDate())
  )

  return next
}

function addCalendarMonths(date: Date, months: number) {
  const next = new Date(date)
  const day = next.getDate()

  next.setDate(1)
  next.setMonth(next.getMonth() + months)
  next.setDate(
    Math.min(
      day,
      new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()
    )
  )

  return next
}

function getCalendarDuration(startDate: Date, endDate: Date) {
  const end = new Date(endDate)
  end.setHours(0, 0, 0, 0)

  if (startDate > end) return { years: 0, months: 0, days: 0 }

  const cursor = new Date(startDate)
  let years = 0
  let months = 0

  while (addCalendarYears(cursor, 1) <= end) {
    cursor.setTime(addCalendarYears(cursor, 1).getTime())
    years += 1
  }

  while (addCalendarMonths(cursor, 1) <= end) {
    cursor.setTime(addCalendarMonths(cursor, 1).getTime())
    months += 1
  }

  const days = Math.max(
    0,
    Math.floor((end.getTime() - cursor.getTime()) / DAY_IN_MS)
  )

  return { years, months, days }
}

function formatRelativeUpdate(
  dateString: string,
  isZh: boolean,
  t: (key: string) => string
) {
  const updatedAt = new Date(dateString)
  const now = new Date()
  updatedAt.setHours(0, 0, 0, 0)
  now.setHours(0, 0, 0, 0)

  if (Number.isNaN(updatedAt.getTime()) || updatedAt > now) {
    return dateString
  }

  const totalDays = Math.floor(
    (now.getTime() - updatedAt.getTime()) / DAY_IN_MS
  )
  if (totalDays === 0) return t('blog.sidebar.stats.relative.today')

  const formatPart = (
    value: number,
    unit: 'day' | 'week' | 'month' | 'year'
  ) => {
    const key = `blog.sidebar.stats.relative.${unit}${value === 1 ? '' : 's'}`
    return isZh ? `${value}${t(key)}` : `${value} ${t(key)}`
  }
  const finish = (value: string) =>
    isZh ? `${value}${t('blog.sidebar.stats.relative.ago')}` : `${value} ago`

  if (totalDays <= 14) return finish(formatPart(totalDays, 'day'))

  const duration = getCalendarDuration(updatedAt, now)
  if (duration.years > 0) {
    return finish(
      [
        formatPart(duration.years, 'year'),
        duration.months > 0 ? formatPart(duration.months, 'month') : null,
      ]
        .filter(Boolean)
        .join(isZh ? '' : ' ')
    )
  }
  if (duration.months > 0) {
    return finish(
      [
        formatPart(duration.months, 'month'),
        duration.days > 0 ? formatPart(duration.days, 'day') : null,
      ]
        .filter(Boolean)
        .join(isZh ? '' : ' ')
    )
  }

  const weeks = Math.floor(totalDays / 7)
  const days = totalDays % 7
  return finish(
    [formatPart(weeks, 'week'), days > 0 ? formatPart(days, 'day') : null]
      .filter(Boolean)
      .join(isZh ? '' : ' ')
  )
}

export function StatsWidget({ posts, compact = false }: StatsWidgetProps) {
  const { i18n, t } = useTranslation()
  const locale = i18n.language?.startsWith('zh') ? 'zh-CN' : 'en-US'
  const isZh = locale === 'zh-CN'
  const [runningTimeDisplay, setRunningTimeDisplay] =
    useState<RunningTimeDisplay>('days')

  // Calculate stats
  const totalPosts = posts.length

  const totalWords = posts.reduce((acc, post) => {
    return acc + (post.wordCount ?? 0)
  }, 0)

  const siteStartDateString =
    import.meta.env.VITE_SITE_START_DATE || '2026-02-27'
  const startDate = new Date(siteStartDateString)
  startDate.setHours(0, 0, 0, 0)

  const runningDays = Math.max(
    0,
    Math.floor((Date.now() - startDate.getTime()) / DAY_IN_MS + 1)
  )

  const runningTimeValue = (() => {
    const formatDurationPart = (
      value: number,
      unit: 'year' | 'month' | 'day'
    ) => {
      const unitKey = isZh || value !== 1 ? `${unit}s` : unit
      const unitLabel = t(`blog.sidebar.stats.units.${unitKey}`)
      return isZh ? `${value}${unitLabel}` : `${value} ${unitLabel}`
    }

    if (runningTimeDisplay === 'days') {
      return formatDurationPart(runningDays, 'day')
    }

    const duration = getCalendarDuration(startDate, new Date())
    const values = [
      duration.years > 0 ? formatDurationPart(duration.years, 'year') : null,
      duration.months > 0 ? formatDurationPart(duration.months, 'month') : null,
      duration.days > 0 ? formatDurationPart(duration.days, 'day') : null,
    ].filter((value): value is string => value !== null)

    return values.join(isZh ? '' : ' ') || formatDurationPart(0, 'day')
  })()

  const totalWordsValue = `${new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(totalWords / (isZh ? 10000 : 1000))}${isZh ? '万' : 'k'}`

  const lastUpdatedString = (() => {
    if (posts.length === 0)
      return formatRelativeUpdate(siteStartDateString, isZh, t)
    const latest = posts
      .map((post) => {
        const dateString = post.updated || post.date
        return { dateString, time: new Date(dateString).getTime() }
      })
      .reduce((current, candidate) =>
        candidate.time > current.time ? candidate : current
      )
    return formatRelativeUpdate(latest.dateString, isZh, t)
  })()

  return (
    <Card
      as="aside"
      className={cn(styles.widgetCard, compact && 'p-3 sm:p-4')}
    >
      <div className={cn(styles.widgetHeader, compact && 'mb-2 pb-2')}>
        <Activity size={20} className="text-green-500" />
        <h3 className={styles.widgetTitle}>{t('blog.sidebar.stats.title')}</h3>
      </div>

      <div
        className={cn(
          styles.statsGrid,
          compact && styles.statsGridCompact
        )}
      >
        <StatItem
          compact={compact}
          icon={<Clock size={16} />}
          label={t('blog.sidebar.stats.runningTime')}
          value={runningTimeValue}
          onClick={() =>
            setRunningTimeDisplay((current) =>
              current === 'days' ? 'calendar' : 'days'
            )
          }
          ariaLabel={`${t('blog.sidebar.stats.runningTime')}: ${runningTimeValue}. ${t('blog.sidebar.stats.toggleRunningTime')}`}
        />
        <StatItem
          compact={compact}
          icon={<FileText size={16} />}
          label={t('blog.sidebar.stats.articleCount')}
          value={totalPosts}
        />
        <StatItem
          compact={compact}
          icon={<LuWholeWord size={16} />}
          label={t('blog.sidebar.stats.wordCount')}
          value={totalWordsValue}
        />
        <StatItem
          compact={compact}
          icon={<LuHammer size={16} />}
          label={t('blog.sidebar.stats.lastUpdate')}
          value={lastUpdatedString}
        />
      </div>
    </Card>
  )
}

function StatItem({
  icon,
  label,
  value,
  onClick,
  ariaLabel,
  compact,
}: {
  icon: React.ReactNode
  label: string
  value: string | number
  onClick?: () => void
  ariaLabel?: string
  compact: boolean
}) {
  const content = (
    <>
      <div
        className={cn(
          styles.statIconWrapper,
          compact && styles.statIconWrapperCompact
        )}
      >
        {icon}
      </div>
      <div
        className={cn(styles.statContent, compact && styles.statContentCompact)}
      >
        <span className={cn(styles.statValue, compact && styles.statValueCompact)}>
          {value}
        </span>
        <span
          className={cn(styles.statLabel, compact && styles.statLabelCompact)}
        >
          {label}
        </span>
      </div>
    </>
  )

  if (onClick) {
    return (
      <button
        type="button"
        className={cn(
          styles.statItem,
          compact && styles.statItemCompact,
          styles.statItemInteractive
        )}
        aria-label={ariaLabel ?? label}
        onClick={onClick}
      >
        {content}
      </button>
    )
  }

  return (
    <div className={cn(styles.statItem, compact && styles.statItemCompact)}>
      {content}
    </div>
  )
}

const styles = {
  widgetCard: widgetCardClass,

  // Profile
  profileContainer:
    'relative -mx-6 -mt-6 mb-1 flex flex-col items-center overflow-hidden px-6 pt-6 pb-4 text-center',
  profileBackdropImage:
    "absolute inset-x-0 top-0 z-0 h-[15rem] rounded-t-2xl bg-[image:url('/images/day-640.avif')] bg-cover bg-center blur-[1.5px] scale-[1.02] [mask-image:linear-gradient(to_bottom,black_0%,black_58%,rgba(0,0,0,0.82)_72%,transparent_100%)] [-webkit-mask-image:linear-gradient(to_bottom,black_0%,black_58%,rgba(0,0,0,0.82)_72%,transparent_100%)] dark:bg-[image:url('/images/night-640.avif')]",
  profileTextScrim:
    'absolute inset-x-0 top-0 z-[1] h-[15rem] rounded-t-2xl bg-[linear-gradient(180deg,rgba(255,255,255,0.08),rgba(255,255,255,0)_24%,rgba(255,255,255,0.58)_54%,rgba(255,255,255,0.94)_74%,rgba(255,255,255,1)_100%)] dark:bg-[linear-gradient(180deg,rgba(15,23,42,0.1),rgba(23,25,28,0)_24%,rgba(23,25,28,0.5)_54%,rgba(23,25,28,0.9)_74%,rgba(23,25,28,1)_100%)]',
  avatarWrapper:
    'relative z-10 mb-4 overflow-hidden rounded-full border-4 border-slate-100 shadow-sm dark:border-[#2b2f36]',
  avatar: 'h-24 w-24 object-cover transition-transform hover:scale-105',
  profileName:
    'relative z-10 mb-2 text-xl font-bold text-slate-900 drop-shadow-[0_1px_1px_rgba(255,255,255,0.35)] dark:text-slate-50 dark:drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]',
  profileSignatureButton:
    'relative z-10 mb-8 cursor-pointer rounded-lg px-2 py-1 transition-colors hover:bg-white/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60 dark:hover:bg-white/5',
  profileSignature:
    'text-sm leading-relaxed text-slate-600 dark:text-slate-300',

  socialRow: 'mt-4 flex justify-center gap-4',
  socialBtn: 'transition-colors hover:text-slate-900 dark:hover:text-slate-200',

  // Common Widget
  widgetHeader:
    'mb-4 flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800',
  widgetHeaderLast: 'mb-4 flex items-center gap-2 pb-3',
  quickLinkRow: 'grid grid-cols-2 gap-2',
  quickLinkHeader: 'flex min-w-0 items-center gap-1.5',
  widgetTitle: 'font-medium text-slate-800 dark:text-slate-100',

  // Stats
  statsGrid: 'grid grid-cols-1 gap-4',
  statsGridCompact: 'grid-cols-2 gap-x-2 gap-y-3',
  statItem: 'flex items-center gap-3',
  statItemCompact: 'gap-2',
  statItemInteractive:
    'w-full cursor-pointer p-0 text-left transition-colors hover:text-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 dark:hover:text-blue-400',
  statIconWrapper:
    'flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
  statIconWrapperCompact: 'h-7 w-7 shrink-0',
  statContent: 'flex flex-col',
  statContentCompact: 'min-w-0',
  statValue: 'font-bold text-slate-800 dark:text-slate-100',
  statValueCompact: 'text-sm',
  statLabel: 'text-xs text-slate-500 dark:text-slate-400',
  statLabelCompact: 'text-[11px] leading-tight',
}
