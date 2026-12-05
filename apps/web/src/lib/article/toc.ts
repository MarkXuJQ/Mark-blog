import GithubSlugger from 'github-slugger'

export type TocItem = { id: string; text: string; level: number }

type SetupTocOptions = {
  topOffset?: number
  headingSelector?: string
  minLevel?: 1 | 2 | 3
  maxLevel?: 1 | 2 | 3
  trackActive?: boolean
}

const HEADING_ID_ATTRIBUTE = 'data-generated-heading-id'

function ensureHeadingId(
  heading: HTMLElement,
  text: string,
  slugger: GithubSlugger
) {
  const existingGeneratedId = heading.getAttribute(HEADING_ID_ATTRIBUTE)
  const explicitId = heading.id || existingGeneratedId

  let candidateId: string
  if (explicitId) {
    candidateId = explicitId
    // Reserve the explicit id so a later heading with the same text gets a
    // suffixed id instead of silently colliding with it.
    slugger.slug(candidateId)
  } else {
    // github-slugger returns '' for text with nothing slugifiable left.
    candidateId = slugger.slug(text) || 'heading'
  }

  heading.id = candidateId
  heading.setAttribute(HEADING_ID_ATTRIBUTE, candidateId)
  return candidateId
}

export type TocNode = {
  id: string
  text: string
  level: number
  children: TocNode[]
}

export function setupTocTree(
  root: HTMLElement,
  onActiveChange: (id: string) => void,
  options: SetupTocOptions = {}
): { tree: TocNode[]; flat: TocItem[]; destroy: () => void } {
  const {
    topOffset = 96,
    headingSelector = '[data-article-heading="true"], [data-article-content="true"] h1, [data-article-content="true"] h2, [data-article-content="true"] h3',
    minLevel = 1,
    maxLevel = 3,
    trackActive = true,
  } = options

  const rawHeadings = Array.from(
    root.querySelectorAll<HTMLElement>(headingSelector)
  )
  const headings = rawHeadings.filter((h) => {
    const level = h.tagName === 'H1' ? 1 : h.tagName === 'H2' ? 2 : 3
    return level >= minLevel && level <= maxLevel
  })

  // A fresh slugger per setup keeps dedup counters independent across calls.
  const slugger = new GithubSlugger()
  const flat: TocItem[] = headings
    .map((h) => {
      const text = (h.textContent || '').trim()
      if (!text) return null
      const id = ensureHeadingId(h, text, slugger)
      const level = h.tagName === 'H1' ? 1 : h.tagName === 'H2' ? 2 : 3
      return { id, text, level }
    })
    .filter(Boolean) as TocItem[]

  const stack: TocNode[] = []
  const tree: TocNode[] = []
  for (const item of flat) {
    const node: TocNode = { ...item, children: [] }
    while (stack.length && stack[stack.length - 1].level >= node.level) {
      stack.pop()
    }
    if (stack.length === 0) {
      tree.push(node)
    } else {
      stack[stack.length - 1].children.push(node)
    }
    stack.push(node)
  }

  let destroy = () => {}

  if (trackActive) {
    let raf = 0
    const detectActive = () => {
      if (headings.length === 0) {
        onActiveChange('')
        return
      }

      const activationLine = topOffset + 12
      let active = headings[0]

      for (const heading of headings) {
        const rect = heading.getBoundingClientRect()
        if (rect.top <= activationLine) {
          active = heading
          continue
        }

        if (active === headings[0] && rect.top < window.innerHeight * 0.72) {
          active = heading
        }
        break
      }

      onActiveChange(active.id)
    }

    const onScroll = () => {
      if (raf) return
      raf = window.requestAnimationFrame(() => {
        detectActive()
        raf = 0
      })
    }

    detectActive()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    window.addEventListener('hashchange', onScroll)
    window.addEventListener('pageshow', onScroll)

    destroy = () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      window.removeEventListener('hashchange', onScroll)
      window.removeEventListener('pageshow', onScroll)
      if (raf) {
        window.cancelAnimationFrame(raf)
        raf = 0
      }
    }
  }

  return { tree, flat, destroy }
}
