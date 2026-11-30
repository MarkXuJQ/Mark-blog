import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { useReducedMotion } from 'framer-motion'
import { X } from 'lucide-react'
import { cn } from '@/lib/classNames'
import '@/assets/styles/games-shelf.css'

type Phase = 'opening' | 'open' | 'closing'
type Opened = { id: number; phase: Phase }
type ShelfPoint = { x: number; y: number }

export interface GameShelfItem {
  id: number
  name: string
  originalName?: string
  coverUrl: string
  storeUrl: string
  playtimeLabel: string
  recentLabel: string
  achievementsLabel: string
  achievementPercent: number
  hasAchievements: boolean
  statusLabel: string | null
}

interface GameShelfProps {
  items: GameShelfItem[]
  labels: {
    openDetail: string
    close: string
    detailLabel: string
    lifetimeLabel: string
    recentLabel: string
    achievementsLabel: string
    achievementMissingLabel: string
    openStoreLabel: string
  }
  className?: string
  rootRef?: RefObject<HTMLDivElement | null>
  flat?: boolean
}

/** Damped spring sampled into a CSS linear() easing, matching the movie shelf. */
function spring(damping: number, duration: number) {
  const a = 1 - damping
  const omega = (2 * Math.PI * 1000) / duration
  const at = (t: number) => {
    if (a >= 1) return 1 - Math.exp(-omega * t) * (1 + omega * t)
    const w = omega * Math.sqrt(1 - a * a)
    return (
      1 -
      Math.exp(-a * omega * t) *
        (Math.cos(w * t) + ((a * omega) / w) * Math.sin(w * t))
    )
  }
  let settle = 0
  for (let t = 0; t < 3; t += 0.002) {
    if (Math.abs(1 - at(t)) > 0.001) settle = t
  }
  const points = Array.from({ length: 41 }, (_, index) =>
    index === 40 ? 1 : Math.round(at((index / 40) * settle) * 1e4) / 1e4
  )
  return {
    easing: `linear(${points.join(', ')})`,
    duration: Math.round(settle * 1000),
  }
}

const FLIGHT = spring(0.14, 520)
const ROOT_VARS = {
  '--lift': 0.26,
} as CSSProperties

const easingOf = ({ easing }: { easing: string }) =>
  typeof CSS !== 'undefined' && CSS.supports('transition-timing-function', easing)
    ? easing
    : 'cubic-bezier(0.2, 0.8, 0.2, 1)'

function pointOf(event: PointerEvent<HTMLElement>): ShelfPoint {
  const box = event.currentTarget.getBoundingClientRect()
  return {
    x: (event.clientX - box.left) / box.width,
    y: (event.clientY - box.top) / box.height,
  }
}

function pointerAngle(element: HTMLElement, clientX: number, clientY: number) {
  const box = element.getBoundingClientRect()
  return Math.atan2(
    clientY - (box.top + box.height / 2),
    clientX - (box.left + box.width / 2)
  )
}

function shortestAngle(from: number, to: number) {
  let delta = to - from
  while (delta > Math.PI) delta -= Math.PI * 2
  while (delta < -Math.PI) delta += Math.PI * 2
  return delta
}

export function GameShelf({
  items,
  labels,
  className,
  rootRef,
  flat = false,
}: GameShelfProps) {
  const titleId = useId().replace(/[^\w-]/g, '')
  const reduced = useReducedMotion()
  const buttons = useRef(new Map<number, HTMLButtonElement>())
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const flyerRef = useRef<HTMLDivElement>(null)
  const leafRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const slotRef = useRef<HTMLDivElement>(null)
  const discRef = useRef<HTMLSpanElement>(null)
  const discDragRef = useRef<{
    id: number
    angle: number
    total: number
    rotation: number
    started: boolean
  } | null>(null)
  const discRotationRef = useRef(0)
  const departureRef = useRef<DOMRect | null>(null)
  const openedRef = useRef<Opened | null>(null)
  const runningAnimations = useRef(new Set<Animation>())
  const [hoveredId, setHoveredId] = useState<number | null>(null)
  const [opened, setOpened] = useState<Opened | null>(null)

  const openedItem = opened
    ? (items.find((item) => item.id === opened.id) ?? null)
    : null

  useEffect(() => {
    const animations = runningAnimations.current
    return () => animations.forEach((animation) => animation.cancel())
  }, [])

  const play = useCallback(
    (
      element: Element | null,
      keyframes: Keyframe[],
      options: KeyframeAnimationOptions
    ) => {
      if (!element) return null
      const animation = element.animate(keyframes, options)
      runningAnimations.current.add(animation)
      const forget = () => runningAnimations.current.delete(animation)
      animation.finished.then(forget, forget)
      return animation
    },
    []
  )

  const allDone = useCallback(
    (animations: (Animation | null)[]) =>
      Promise.all(animations.map((animation) => animation?.finished)).then(
        () => true,
        () => false
      ),
    []
  )

  const scaleOf = useCallback(() => {
    const element = rootRef?.current
    return element
      ? element.getBoundingClientRect().width / element.offsetWidth || 1
      : 1
  }, [rootRef])

  const rest = useCallback((id: number) => {
    const button = buttons.current.get(id)
    if (!button) return
    button.style.setProperty('--rx', '0deg')
    button.style.setProperty('--ry', '0deg')
  }, [])

  const lean = useCallback((id: number, at: ShelfPoint) => {
    if (flat) return
    const button = buttons.current.get(id)
    if (!button) return
    const x = Math.min(1, Math.max(0, at.x))
    const y = Math.min(1, Math.max(0, at.y))
    button.style.setProperty('--rx', `${((y - 0.5) * 2 * 11).toFixed(2)}deg`)
    button.style.setProperty('--ry', `${(-(x - 0.5) * 2 * 15).toFixed(2)}deg`)
  }, [flat])

  const hover = useCallback((id: number | null) => {
    setHoveredId((current) => (current === id ? current : id))
  }, [])

  const onDiscPointerDown = useCallback(
    (event: PointerEvent<HTMLSpanElement>) => {
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      const angle = pointerAngle(
        event.currentTarget,
        event.clientX,
        event.clientY
      )
      discDragRef.current = {
        id: event.pointerId,
        angle,
        total: 0,
        rotation: discRotationRef.current,
        started: false,
      }
    },
    []
  )

  const onDiscPointerMove = useCallback(
    (event: PointerEvent<HTMLSpanElement>) => {
      const drag = discDragRef.current
      if (!drag || drag.id !== event.pointerId) return
      const angle = pointerAngle(
        event.currentTarget,
        event.clientX,
        event.clientY
      )
      drag.total += shortestAngle(drag.angle, angle)
      drag.angle = angle
      if (!drag.started && Math.abs(drag.total) < (3 * Math.PI) / 180) return
      drag.started = true
      const rotation = drag.rotation + (drag.total * 180) / Math.PI
      discRotationRef.current = rotation
      discRef.current?.style.setProperty('--disc-rotation', `${rotation}deg`)
    },
    []
  )

  const onDiscPointerUp = useCallback(
    (event: PointerEvent<HTMLSpanElement>) => {
      if (discDragRef.current?.id !== event.pointerId) return
      discDragRef.current = null
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    },
    []
  )

  const finishClose = useCallback((id: number) => {
    openedRef.current = null
    setOpened(null)
    buttons.current.get(id)?.focus({ preventScroll: true })
  }, [])

  const open = useCallback(
    (id: number) => {
      const current = openedRef.current
      if (current?.id === id && current.phase !== 'closing') return
      const cover = buttons.current.get(id)?.querySelector('[data-cover]')
      departureRef.current = cover ? cover.getBoundingClientRect() : null
      runningAnimations.current.forEach((animation) => animation.cancel())
      discDragRef.current = null
      discRotationRef.current = 0
      discRef.current?.style.setProperty('--disc-rotation', '0deg')
      hover(null)
      const next: Opened = { id, phase: reduced ? 'open' : 'opening' }
      openedRef.current = next
      setOpened(next)
    },
    [hover, reduced]
  )

  const close = useCallback(() => {
    const current = openedRef.current
    if (!current || current.phase === 'closing') return
    if (reduced) {
      finishClose(current.id)
      return
    }
    runningAnimations.current.forEach((animation) => animation.cancel())
    const next: Opened = { ...current, phase: 'closing' }
    openedRef.current = next
    setOpened(next)
  }, [finishClose, reduced])

  const playOpening = useCallback(() => {
    const element = flyerRef.current
    const current = openedRef.current
    if (!element || !current) return
    const from = departureRef.current
    const box = slotRef.current?.getBoundingClientRect()
    if (!box) return
    const scale = scaleOf()
    const animations = [
      play(panelRef.current, [{ opacity: 0 }, { opacity: 1 }], {
        duration: 120,
        easing: 'ease-out',
      }),
      from
        ? play(
            element,
            [
              {
                transform: `translate(${(from.left - box.left) / scale}px, ${(from.top - box.top) / scale}px) scale(${from.width / box.width})`,
              },
              { transform: 'none' },
            ],
            { duration: FLIGHT.duration, easing: easingOf(FLIGHT) }
          )
        : null,
      play(
        leafRef.current,
        [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-155deg)' }],
        {
          duration: FLIGHT.duration,
          delay: 80,
          easing: easingOf(FLIGHT),
          fill: 'backwards',
        }
      ),
    ]
    allDone(animations).then((done) => {
      const later = openedRef.current
      if (!done || later?.id !== current.id || later.phase !== 'opening') return
      const next: Opened = { ...later, phase: 'open' }
      openedRef.current = next
      setOpened(next)
    })
  }, [allDone, play, scaleOf])

  const playClosing = useCallback(() => {
    const current = openedRef.current
    if (!current) return
    const cover = buttons.current.get(current.id)?.querySelector('[data-cover]')
    const box = slotRef.current?.getBoundingClientRect()
    if (!box) return
    const scale = scaleOf()
    const to = cover?.getBoundingClientRect()
    const animations = [
      play(
        panelRef.current,
        [
          { opacity: 1, offset: 0 },
          { opacity: 1, offset: 0.86 },
          { opacity: 0, offset: 1 },
        ],
        { duration: FLIGHT.duration, delay: 100, easing: 'ease-in', fill: 'forwards' }
      ),
      to
        ? play(
            flyerRef.current,
            [
              { transform: 'none' },
              {
                transform: `translate(${(to.left - box.left) / scale}px, ${(to.top - box.top) / scale}px) scale(${to.width / box.width})`,
              },
            ],
            {
              duration: FLIGHT.duration,
              delay: 100,
              easing: easingOf(FLIGHT),
              fill: 'forwards',
            }
          )
        : play(flyerRef.current, [{ opacity: 1 }, { opacity: 0 }], {
            duration: 220,
            fill: 'forwards',
          }),
      play(
        leafRef.current,
        [{ transform: 'rotateY(-155deg)' }, { transform: 'rotateY(0deg)' }],
        {
          duration: 300,
          easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
          fill: 'forwards',
        }
      ),
    ]
    allDone(animations).then((done) => {
      if (!done || openedRef.current?.id !== current.id) return
      finishClose(current.id)
    })
  }, [allDone, finishClose, play, scaleOf])

  useLayoutEffect(() => {
    if (opened?.phase === 'opening') playOpening()
    else if (opened?.phase === 'closing') playClosing()
  }, [opened?.phase, opened?.id, playOpening, playClosing])

  useEffect(() => {
    if (
      openedRef.current &&
      !items.some((item) => item.id === openedRef.current?.id)
    ) {
      close()
    }
  }, [items, close])

  useEffect(() => {
    if (!opened || opened.phase === 'closing') return
    const timer = window.setTimeout(() => {
      closeButtonRef.current?.focus({ preventScroll: true })
    }, 0)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [opened, close])

  return (
    <div
      ref={rootRef}
      className={cn('game-shelf', className)}
      style={ROOT_VARS}
      data-flat={flat || undefined}
    >
      {items.map((item) => {
        const awake = hoveredId === item.id
        const solid = !flat && awake
        return (
          <div
            key={item.id}
            className="game-shelf__slot"
            data-awake={awake || undefined}
          >
            <button
              ref={(element) => {
                if (element) buttons.current.set(item.id, element)
                else buttons.current.delete(item.id)
              }}
              type="button"
              className="game-shelf__book"
              aria-label={`${labels.openDetail}: ${item.name}`}
              data-pose={solid ? 'tilt' : 'rest'}
              data-open={opened?.id === item.id || undefined}
              onClick={() => open(item.id)}
              onPointerEnter={(event) => {
                if (event.pointerType === 'touch') return
                hover(item.id)
                lean(item.id, pointOf(event))
              }}
              onPointerMove={(event) => {
                if (event.pointerType === 'touch') return
                lean(item.id, pointOf(event))
              }}
              onPointerLeave={() => {
                hover(null)
                rest(item.id)
              }}
              onFocus={() => {
                hover(item.id)
                lean(item.id, { x: 0.5, y: 0.5 })
              }}
              onBlur={() => {
                hover(null)
                rest(item.id)
              }}
            >
              <span className="game-shelf__shadow" aria-hidden="true" />
              <span className="game-shelf__volume" data-solid={solid || undefined}>
                <span className="game-shelf__cover" data-cover="">
                  <span className="game-shelf__fallback">{item.name}</span>
                  <img
                    src={item.coverUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    onError={(event) => {
                      event.currentTarget.style.display = 'none'
                    }}
                  />
                  <span className="game-shelf__cover-shade" />
                  <span className="game-shelf__cover-info">
                    <span className="game-shelf__cover-name">{item.name}</span>
                    <span className="game-shelf__cover-time">
                      {item.playtimeLabel}
                    </span>
                  </span>
                </span>
                {solid ? (
                  <>
                    <span className="game-shelf__edge" />
                    <span className="game-shelf__top" />
                    <span className="game-shelf__bottom" />
                  </>
                ) : null}
              </span>
            </button>
            <span className="game-shelf__caption" title={item.name}>
              {item.name}
            </span>
          </div>
        )
      })}

      {openedItem && typeof document !== 'undefined'
        ? createPortal(
            <div className="fixed inset-0 z-[120] overflow-y-auto">
              <div
                className="game-shelf__backdrop"
                aria-hidden="true"
                onClick={close}
              />
              <div className="pointer-events-none relative flex min-h-full items-center justify-center p-4 sm:p-6">
                <div
                  ref={panelRef}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby={`${titleId}-title`}
                  data-phase={opened?.phase}
                  className="game-shelf__dialog pointer-events-auto"
                >
                  <div ref={flyerRef} className="game-shelf__spread">
                    <div ref={leafRef} className="game-shelf__leaf">
                      <div className="game-shelf__leaf-face game-shelf__leaf-front">
                        <img
                          src={openedItem.coverUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          onError={(event) => {
                            event.currentTarget.style.display = 'none'
                          }}
                        />
                        <span className="game-shelf__cover-shade" />
                      </div>
                      <div className="game-shelf__leaf-face game-shelf__leaf-inside">
                        <span
                          ref={discRef}
                          className="game-shelf__disc"
                          aria-hidden="true"
                          onPointerDown={onDiscPointerDown}
                          onPointerMove={onDiscPointerMove}
                          onPointerUp={onDiscPointerUp}
                          onPointerCancel={onDiscPointerUp}
                        >
                          <span className="game-shelf__disc-face">
                            <span className="game-shelf__disc-label">
                              <img
                                src={openedItem.coverUrl}
                                alt=""
                                referrerPolicy="no-referrer"
                                onError={(event) => {
                                  event.currentTarget.style.display = 'none'
                                }}
                              />
                            </span>
                          </span>
                          <span className="game-shelf__disc-shine" />
                        </span>
                        <span className="game-shelf__inside-title">
                          {openedItem.name}
                        </span>
                      </div>
                    </div>

                    <div ref={slotRef} className="game-shelf__panel-page">
                      <div className="flex items-start justify-between gap-2">
                        <span className="game-shelf__panel-eyebrow">
                          {labels.detailLabel}
                        </span>
                        <button
                          ref={closeButtonRef}
                          type="button"
                          aria-label={labels.close}
                          onClick={close}
                          className="game-shelf__close"
                        >
                          <X size={18} />
                        </button>
                      </div>

                      <h2
                        id={`${titleId}-title`}
                        className="game-shelf__panel-title"
                      >
                        {openedItem.name}
                      </h2>
                      {openedItem.originalName &&
                      openedItem.originalName !== openedItem.name ? (
                        <p className="game-shelf__panel-original">
                          {openedItem.originalName}
                        </p>
                      ) : null}

                      <dl className="game-shelf__panel-stats">
                        <div>
                          <dt>{labels.lifetimeLabel}</dt>
                          <dd>{openedItem.playtimeLabel}</dd>
                        </div>
                        <div>
                          <dt>{labels.recentLabel}</dt>
                          <dd>{openedItem.recentLabel}</dd>
                        </div>
                        <div>
                          <dt>{labels.achievementsLabel}</dt>
                          <dd>
                            {openedItem.hasAchievements
                              ? openedItem.achievementsLabel
                              : labels.achievementMissingLabel}
                          </dd>
                        </div>
                      </dl>

                      {openedItem.hasAchievements ? (
                        <div
                          className="game-shelf__panel-progress"
                          aria-hidden="true"
                        >
                          <span
                            style={{ width: `${openedItem.achievementPercent}%` }}
                          />
                        </div>
                      ) : null}

                      {openedItem.statusLabel ? (
                        <p className="game-shelf__panel-status">
                          {openedItem.statusLabel}
                        </p>
                      ) : null}

                      <a
                        href={openedItem.storeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="game-shelf__panel-link"
                      >
                        {labels.openStoreLabel}
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  )
}
