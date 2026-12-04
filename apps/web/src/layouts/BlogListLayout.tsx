import { Outlet } from 'react-router-dom'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import {
  LeftSidebarWidget,
  QuickLinksWidget,
  StatsWidget,
} from '@/components/blog/BlogWidgets'
import { RecentCommentsWidget } from '@/components/blog/RecentCommentsWidget'
import { MobileBlogDrawer } from '@/components/blog/MobileBlogDrawer'
import { ReaderModeToggle } from '@/components/blog/ReaderModeToggle'
import { getAllPostSummaries } from '@/lib/content/postSummaries'
import { cn } from '@/lib/classNames'
import { useReaderMode } from '@/hooks/useReaderMode'

export type BlogListOutletContext = {
  simpleMode: boolean
}

export function BlogListLayout() {
  const { i18n } = useTranslation()
  const posts = getAllPostSummaries(i18n.language)
  const { isMounted, mode, setMode, simpleMode, cleanMode } = useReaderMode()
  const outletContext = useMemo(
    () => ({ simpleMode }) satisfies BlogListOutletContext,
    [simpleMode]
  )

  return (
    <div className={styles.container}>
      <span id="page-top" />
      <div
        className={cn(styles.layoutGrid, simpleMode && styles.simpleLayoutGrid)}
      >
        <aside
          className={cn(
            styles.leftSidebar,
            (simpleMode || cleanMode) && '!hidden'
          )}
        >
          <div className={styles.stickyWrapper}>
            <LeftSidebarWidget />
          </div>
        </aside>

        <main
          id="main-content"
          className={cn(
            styles.mainContent,
            (simpleMode || cleanMode) && styles.simpleMainContent
          )}
        >
          <Outlet context={outletContext} />
        </main>

        <aside className={cn(styles.rightSidebar, simpleMode && '!hidden')}>
          <div className={cn(styles.stickyWrapper, cleanMode && 'space-y-2')}>
            {cleanMode ? <QuickLinksWidget /> : null}
            <StatsWidget posts={posts} compact={cleanMode} />
            <RecentCommentsWidget />
          </div>
        </aside>
      </div>

      {isMounted ? (
        <>
          <ReaderModeToggle mode={mode} onChange={setMode} />
          <MobileBlogDrawer mode={mode} onModeChange={setMode} />
        </>
      ) : null}
    </div>
  )
}

const styles = {
  container: 'mx-auto flex w-full max-w-[1480px] flex-1 flex-col px-4',
  layoutGrid: 'flex flex-1 items-stretch justify-center gap-8',
  simpleLayoutGrid: 'gap-0',
  leftSidebar: 'hidden w-[260px] shrink-0 lg:block',
  rightSidebar: 'hidden w-[260px] shrink-0 xl:block',
  stickyWrapper:
    'sticky top-[86px] h-[calc(100vh-8rem)] space-y-6 overflow-y-auto pb-10 scrollbar-hide',
  mainContent:
    'flex w-full min-w-0 max-w-[660px] flex-1 flex-col md:max-w-[700px] lg:max-w-[760px] xl:max-w-[820px]',
  simpleMainContent:
    'max-w-[740px] md:max-w-[780px] lg:max-w-[820px] xl:max-w-[860px]',
}
