import * as React from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { cn } from '@/lib/classNames'

export interface DonutChartSegment {
  value: number
  /** Any valid CSS colour; the arc is stroked with it. */
  color: string
  label: string
}

interface DonutChartProps extends React.HTMLAttributes<HTMLDivElement> {
  data: DonutChartSegment[]
  totalValue?: number
  size?: number
  strokeWidth?: number
  animationDuration?: number
  animationDelayPerSegment?: number
  highlightOnHover?: boolean
  centerContent?: React.ReactNode
  /** Fired when a segment is hovered, or null when the pointer leaves. */
  onSegmentHover?: (segment: DonutChartSegment | null) => void
}

/**
 * Animated multi-segment ring.
 *
 * Adapted from the shadcn-style DonutChart to this repo's conventions: colours
 * come in as plain CSS (the project has no `--card`/`--border` shadcn tokens)
 * and `cn` lives in `@/lib/classNames`. Everything else — staggered draw-in,
 * per-segment hover glow, crossfading centre content — behaves as in the
 * original, and honours prefers-reduced-motion.
 */
const DonutChart = React.forwardRef<HTMLDivElement, DonutChartProps>(
  (
    {
      data,
      totalValue: propTotalValue,
      size = 200,
      strokeWidth = 20,
      animationDuration = 1,
      animationDelayPerSegment = 0.05,
      highlightOnHover = true,
      centerContent,
      onSegmentHover,
      className,
      ...props
    },
    ref
  ) => {
    const [hoveredSegment, setHoveredSegment] =
      React.useState<DonutChartSegment | null>(null)
    const reduceMotion = useReducedMotion()

    const totalValue = React.useMemo(
      () =>
        propTotalValue || data.reduce((sum, segment) => sum + segment.value, 0),
      [data, propTotalValue]
    )

    const radius = size / 2 - strokeWidth / 2
    const circumference = 2 * Math.PI * radius

    React.useEffect(() => {
      onSegmentHover?.(hoveredSegment)
    }, [hoveredSegment, onSegmentHover])

    // Precompute offsets so the render body stays free of a mutable cursor.
    const arcs = React.useMemo(() => {
      let cursor = 0
      return data.map((segment) => {
        const fraction = totalValue > 0 ? segment.value / totalValue : 0
        const arc = {
          segment,
          fraction,
          percent: fraction * 100,
          length: fraction * circumference,
          offset: cursor,
        }
        cursor += fraction * circumference
        return arc
      })
    }, [data, totalValue, circumference])

    /**
     * Resolve the segment under the pointer from its angle.
     *
     * Stacked dash-stroked hit circles cannot do this reliably: a ring starts
     * and ends at the same 12 o'clock point, so the last slice's round cap sits
     * on top of the first slice's start and steals its hover. Measuring the
     * pointer's angle instead gives one unambiguous answer per position.
     */
    const segmentFromPointer = React.useCallback(
      (event: React.MouseEvent<HTMLElement>) => {
        const rect = event.currentTarget.getBoundingClientRect()
        const cx = rect.left + rect.width / 2
        const cy = rect.top + rect.height / 2
        const dx = event.clientX - cx
        const dy = event.clientY - cy
        const distance = Math.hypot(dx, dy)

        // Only the band the ring occupies is interactive; the hole and the
        // space outside it clear the highlight instead of guessing.
        const outer = radius + strokeWidth / 2 + 6
        const inner = radius - strokeWidth / 2 - 6
        if (distance > outer || distance < inner) return null

        // atan2 gives -PI..PI from 3 o'clock; the ring starts at 12 o'clock and
        // runs clockwise, matching the -90deg rotation applied to the svg.
        let angle = Math.atan2(dy, dx) + Math.PI / 2
        if (angle < 0) angle += Math.PI * 2

        const travelled = (angle / (Math.PI * 2)) * circumference
        const hit = arcs.find(
          (arc) =>
            arc.length > 0 &&
            travelled >= arc.offset &&
            travelled < arc.offset + arc.length
        )
        return hit?.segment ?? null
      },
      [arcs, circumference, radius, strokeWidth]
    )

    return (
      <div
        ref={ref}
        className={cn('relative flex items-center justify-center', className)}
        style={{ width: size, height: size }}
        onMouseMove={
          highlightOnHover
            ? (event) => setHoveredSegment(segmentFromPointer(event))
            : undefined
        }
        onMouseLeave={
          highlightOnHover ? () => setHoveredSegment(null) : undefined
        }
        {...props}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90 overflow-visible"
          aria-hidden="true"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="transparent"
            strokeWidth={strokeWidth}
            className="stroke-slate-200/60 dark:stroke-[#23262c]"
          />

          <AnimatePresence>
            {arcs.map((arc, index) => {
              if (arc.segment.value <= 0) return null
              const isActive = hoveredSegment?.label === arc.segment.label

              return (
                <motion.circle
                  key={arc.segment.label || index}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="transparent"
                  stroke={arc.segment.color}
                  strokeDasharray={`${arc.length} ${circumference}`}
                  initial={
                    reduceMotion
                      ? false
                      : { opacity: 0, strokeDashoffset: circumference }
                  }
                  animate={{
                    opacity: 1,
                    strokeDashoffset: -arc.offset,
                    // The hovered slice thickens in place. Radius is unchanged,
                    // so the ring grows both inward and outward and the overall
                    // silhouette stays circular.
                    strokeWidth: isActive ? strokeWidth + 7 : strokeWidth,
                  }}
                  transition={{
                    opacity: {
                      duration: 0.3,
                      delay: reduceMotion
                        ? 0
                        : index * animationDelayPerSegment,
                    },
                    strokeDashoffset: {
                      duration: reduceMotion ? 0 : animationDuration,
                      delay: reduceMotion
                        ? 0
                        : index * animationDelayPerSegment,
                      ease: 'easeOut',
                    },
                    strokeWidth: { duration: 0.18, ease: 'easeOut' },
                  }}
                  strokeLinecap="round"
                  style={{
                    filter: isActive
                      ? `drop-shadow(0 0 7px ${arc.segment.color})`
                      : 'none',
                    transition: 'filter 0.18s ease-out',
                  }}
                  pointerEvents="none"
                />
              )
            })}
          </AnimatePresence>
        </svg>

        {centerContent ? (
          <div
            className="pointer-events-none absolute flex flex-col items-center justify-center"
            style={{
              width: size - strokeWidth * 2.5,
              height: size - strokeWidth * 2.5,
            }}
          >
            {centerContent}
          </div>
        ) : null}
      </div>
    )
  }
)

DonutChart.displayName = 'DonutChart'

export { DonutChart }
