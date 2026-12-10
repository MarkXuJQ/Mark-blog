import { useEffect } from 'react'

const EMOTION_IMAGE_SELECTOR = 'img.article-inline-emotion'

/**
 * Marks inline emotion images that failed to load so CSS can collapse them.
 *
 * The stickers come from third-party CDNs (jsDelivr, an Aliyun OSS bucket,
 * owo.imaegoo.com), so a pack can go offline, rate-limit, hotlink-block or be
 * unreachable behind a restricted network. All of those surface the same way: a
 * broken-image glyph and the alt text sitting mid-sentence, which is worse than
 * showing nothing at all.
 *
 * Rather than removing the node, this only sets `data-emotion-failed`, letting
 * CSS hide it. Keeping the element means:
 *  - the surrounding paragraph keeps its original markup, so nothing else on
 *    the page reflows or re-wraps;
 *  - the failure is revertible (e.g. a later `load` event clears the flag), and
 *  - React never sees a DOM node vanish from under it.
 *
 * Runs after the article HTML is in the DOM. `complete` is checked up front
 * because an image may have already finished (and failed) before this effect
 * attached its listener — the `error` event does not fire retroactively.
 */
export function useArticleInlineEmotions(
  containerRef: React.RefObject<HTMLElement | null>,
  contentKey?: string
) {
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const images = Array.from(
      container.querySelectorAll<HTMLImageElement>(EMOTION_IMAGE_SELECTOR)
    )
    if (images.length === 0) return

    const cleanups: Array<() => void> = []

    images.forEach((img) => {
      const markFailed = () => {
        img.dataset.emotionFailed = 'true'
      }
      const markLoaded = () => {
        delete img.dataset.emotionFailed
      }

      // An image that already finished loading and failed will never emit
      // `error`, so settle its state synchronously first.
      if (img.complete) {
        if (img.naturalWidth === 0) markFailed()
        return
      }

      img.addEventListener('error', markFailed)
      img.addEventListener('load', markLoaded)
      cleanups.push(() => {
        img.removeEventListener('error', markFailed)
        img.removeEventListener('load', markLoaded)
      })
    })

    return () => {
      cleanups.forEach((cleanup) => cleanup())
    }
  }, [containerRef, contentKey])
}
