import {
  Children,
  cloneElement,
  createElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react'
import {
  animate,
  useInView,
  type AnimationPlaybackControls,
} from 'framer-motion'
import SplitType from 'split-type'
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion'

export type TextRevealBlockDirection = 'down' | 'left' | 'right' | 'up'

interface DirectionConfig {
  axis: 'scaleX' | 'scaleY'
  exitOrigin: string
}

const DIRECTION_CONFIG = {
  down: { axis: 'scaleY', exitOrigin: 'top center' },
  left: { axis: 'scaleX', exitOrigin: 'right center' },
  right: { axis: 'scaleX', exitOrigin: 'left center' },
  up: { axis: 'scaleY', exitOrigin: 'bottom center' },
} as const satisfies Record<TextRevealBlockDirection, DirectionConfig>

// easeOutExpo-like cubic-bezier, close to the former power4.out feel.
const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1]

export interface TextRevealBlockProps {
  animateOnScroll?: boolean
  as?: keyof React.JSX.IntrinsicElements
  blockColor?: string
  children?: ReactNode
  className?: string
  delay?: number
  direction?: TextRevealBlockDirection
  duration?: number
  scroller?: Element | Window
  scrollReadyEvent?: string
  stagger?: number
  text?: string
}

interface LineSetup {
  blocks: HTMLDivElement[]
  lines: Element[]
  splits: SplitType[]
}

interface AnimationOptions {
  blockColor: string
  container: HTMLElement
  delay: number
  direction: TextRevealBlockDirection
  duration: number
  stagger: number
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === 'function') ref(value)
  else if (ref && typeof ref === 'object')
    (ref as { current: T | null }).current = value
}

function mergeRefs<T>(...refs: Array<Ref<T> | undefined>) {
  return (node: T | null) => refs.forEach((ref) => assignRef(ref, node))
}

function getCloneableChild(node: ReactNode): ReactElement | null {
  if (isValidElement(node)) return node

  let found: ReactElement | null = null
  let count = 0
  Children.forEach(node, (child) => {
    if (child == null || child === false) return
    if (typeof child === 'string' && child.trim() === '') return
    if (isValidElement(child)) found = child
    count += 1
  })
  return count === 1 ? found : null
}

function restoreWrappers(container: HTMLElement) {
  for (const wrapper of container.querySelectorAll('.text-reveal-block-line')) {
    const firstChild = wrapper.firstChild
    if (wrapper.parentNode && firstChild) {
      wrapper.parentNode.insertBefore(firstChild, wrapper)
      wrapper.remove()
    }
  }
}

function setupLineReveal(
  container: HTMLElement,
  options: AnimationOptions
): LineSetup {
  const splits: SplitType[] = []
  const lines: Element[] = []
  const blocks: HTMLDivElement[] = []
  const { exitOrigin } = DIRECTION_CONFIG[options.direction]
  const elements = container.hasAttribute('data-text-reveal-block-wrapper')
    ? Array.from(container.children)
    : [container]

  for (const element of elements) {
    const split = new SplitType(element as HTMLElement, { types: 'lines' })
    splits.push(split)
    for (const line of split.lines ?? []) {
      const parent = line.parentNode
      if (!parent) continue
      const wrapper = document.createElement('div')
      wrapper.className = 'text-reveal-block-line'
      Object.assign(wrapper.style, {
        position: 'relative',
        display: 'block',
        width: 'max-content',
        maxWidth: '100%',
        overflow: 'hidden',
      })
      parent.insertBefore(wrapper, line)
      wrapper.appendChild(line)
      Object.assign(line.style, { position: 'relative', display: 'block' })
      const block = document.createElement('div')
      block.className = 'text-reveal-block-wipe'
      Object.assign(block.style, {
        position: 'absolute',
        top: '0',
        left: '0',
        width: '101%',
        height: '101%',
        pointerEvents: 'none',
        willChange: 'transform',
        zIndex: '1',
        backgroundColor: options.blockColor,
        transformOrigin: exitOrigin,
      })
      wrapper.appendChild(block)
      lines.push(line)
      blocks.push(block)
    }
  }
  return { splits, lines, blocks }
}

function playBlockReveals(
  setup: LineSetup,
  options: AnimationOptions
): AnimationPlaybackControls[] {
  const { axis } = DIRECTION_CONFIG[options.direction]
  // The block starts at full size covering its line and shrinks away from the
  // exit origin, wiping the text into view.
  const scaleKeyframes =
    axis === 'scaleX' ? { scaleX: [1, 0] } : { scaleY: [1, 0] }
  return setup.blocks.map((block, index) =>
    animate(block, scaleKeyframes, {
      delay: options.delay + index * options.stagger,
      duration: options.duration,
      ease: EASE,
    })
  )
}

function waitForScrollerReady(scroller: Element | Window, readyEvent?: string) {
  if (!readyEvent || scroller !== window) {
    return Promise.resolve()
  }
  return new Promise<void>((resolve) => {
    window.addEventListener(readyEvent, () => resolve(), { once: true })
  })
}

export function TextRevealBlock({
  children,
  text,
  as: Component = 'p',
  className,
  animateOnScroll = true,
  delay = 0,
  blockColor = 'var(--foreground)',
  direction = 'left',
  stagger = 0.15,
  duration = 0.75,
  scroller: scrollerProp,
  scrollReadyEvent,
}: TextRevealBlockProps) {
  const containerRef = useRef<HTMLElement | null>(null)
  const prefersReducedMotion = usePrefersReducedMotion()
  const resolvedChild =
    children ?? (text ? createElement(Component, { className }, text) : null)
  const inView = useInView(containerRef as RefObject<HTMLElement | null>, {
    once: true,
  })
  const [started, setStarted] = useState(false)

  useEffect(() => {
    if (!started && (!animateOnScroll || inView)) setStarted(true)
  }, [animateOnScroll, inView, started])

  useEffect(() => {
    // The prerenderer must emit the same DOM that React hydrates. Splitting
    // inserts line wrappers and inline styles, so mounting it during prerender
    // would make the server HTML differ from the first client tree.
    if (typeof window !== 'undefined' && window.__PRERENDER__) return
    if (!started) return
    const container = containerRef.current
    if (!container) return
    let cancelled = false
    let cleanup: (() => void) | undefined

    const mountAndPlay = async () => {
      const scroller = scrollerProp ?? window
      await waitForScrollerReady(scroller, scrollReadyEvent)
      if (cancelled || !containerRef.current) return
      // Let one frame render so fonts/measurements settle before splitting.
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve())
      )
      if (cancelled || !containerRef.current) return
      const options: AnimationOptions = {
        blockColor,
        container: containerRef.current,
        delay,
        direction,
        duration,
        stagger,
      }
      const setup = setupLineReveal(containerRef.current, options)
      if (prefersReducedMotion) {
        // Reduced motion: keep the text fully visible, just hide the wipes.
        setup.blocks.forEach((block) => {
          block.style.display = 'none'
        })
        // The text is already visible; the wipe elements can stay in the DOM.
        cleanup = () => {
          setup.splits.forEach((split) => split.revert())
          restoreWrappers(containerRef.current!)
        }
        return
      }
      const players = playBlockReveals(setup, options)
      cleanup = () => {
        players.forEach((player) => player.stop())
        setup.splits.forEach((split) => split.revert())
        restoreWrappers(containerRef.current!)
      }
    }

    mountAndPlay().catch(() => undefined)
    return () => {
      cancelled = true
      cleanup?.()
    }
  }, [
    started,
    animateOnScroll,
    delay,
    blockColor,
    direction,
    stagger,
    duration,
    prefersReducedMotion,
    scrollerProp,
    scrollReadyEvent,
  ])

  if (!resolvedChild) return null
  const child = getCloneableChild(resolvedChild)
  if (child) {
    return cloneElement(child as ReactElement<{ ref?: Ref<HTMLElement> }>, {
      ref: mergeRefs(
        containerRef,
        (child as ReactElement<{ ref?: Ref<HTMLElement> }>).props.ref
      ),
    })
  }
  return (
    <div
      data-text-reveal-block-wrapper="true"
      ref={containerRef as Ref<HTMLDivElement>}
    >
      {resolvedChild}
    </div>
  )
}

export default TextRevealBlock
