import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import matter from 'gray-matter'
import { fileURLToPath } from 'node:url'
import { SitemapStream, streamToPromise } from 'sitemap'
import {
  collectMarkdownFiles,
  collectPostMarkdownFiles,
  resolvePostSlug,
} from './post-files.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const DOMAIN = 'https://markxu.icu'

const POSTS_DIR = path.resolve(__dirname, '../../../content/posts')
const MOVIE_REVIEWS_DIR = path.resolve(
  __dirname,
  '../../../content/movies/reviews'
)
const PUBLIC_DIR = path.resolve(__dirname, '../public')
const DIST_DIR = path.resolve(__dirname, '../dist')

console.log(`Scanning posts in: ${POSTS_DIR}`)

if (!fs.existsSync(POSTS_DIR)) {
  console.error(`Posts directory not found: ${POSTS_DIR}`)
  process.exit(1)
}

const files = collectPostMarkdownFiles(POSTS_DIR)

const allPosts = files
  .map((filePath) => {
    const content = fs.readFileSync(filePath, 'utf-8')
    const { data } = matter(content)
    // Draft posts (isDraft: true) are excluded from the sitemap.
    if (data.isDraft === true) return null
    const slug = resolvePostSlug(filePath, data)

    return {
      slug,
      date: data.date
        ? new Date(data.date).toISOString()
        : new Date().toISOString(),
      updated: data.updated ? new Date(data.updated).toISOString() : null,
      title: data.title || slug,
    }
  })
  .filter(Boolean)

const postsBySlug = new Map()
allPosts.forEach((post) => {
  const existing = postsBySlug.get(post.slug)
  if (!existing) {
    postsBySlug.set(post.slug, post)
    return
  }

  const currentTimestamp = new Date(post.updated || post.date).getTime()
  const existingTimestamp = new Date(
    existing.updated || existing.date
  ).getTime()
  if (currentTimestamp > existingTimestamp) {
    postsBySlug.set(post.slug, post)
  }
})

const posts = Array.from(postsBySlug.values())
posts.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

console.log(`Found ${posts.length} posts.`)

const reviewFiles = fs.existsSync(MOVIE_REVIEWS_DIR)
  ? collectMarkdownFiles(MOVIE_REVIEWS_DIR)
  : []
const reviewPages = reviewFiles
  .map((filePath) => {
    const slug = path.basename(filePath, '.md')
    if (slug.toLowerCase() === 'readme' || slug.startsWith('_')) return null

    const content = fs.readFileSync(filePath, 'utf-8')
    const { data } = matter(content)
    const dateIso = data.updated
      ? new Date(data.updated).toISOString()
      : data.date
        ? new Date(data.date).toISOString()
        : null

    return {
      slug,
      updated: dateIso,
    }
  })
  .filter((item) => Boolean(item))

console.log(`Found ${reviewPages.length} movie review pages.`)

const staticUrls = [
  { url: '/', changefreq: 'daily', priority: 1.0 },
  { url: '/blog', changefreq: 'daily', priority: 0.8 },
  { url: '/timeline', changefreq: 'weekly', priority: 0.8 },
  { url: '/archive', changefreq: 'weekly', priority: 0.7 },
  { url: '/about', changefreq: 'monthly', priority: 0.6 },
  { url: '/life', changefreq: 'weekly', priority: 0.6 },
  { url: '/movies', changefreq: 'weekly', priority: 0.6 },
  { url: '/games', changefreq: 'weekly', priority: 0.6 },
  { url: '/projects', changefreq: 'monthly', priority: 0.7 },
  { url: '/lab/fingerblock/', changefreq: 'monthly', priority: 0.7 },
]

const sitemapStream = new SitemapStream({
  hostname: DOMAIN,
  lastmodDateOnly: true,
})
for (const url of staticUrls) sitemapStream.write(url)

for (const post of posts) {
  sitemapStream.write({
    url: `/blog/${encodeURIComponent(post.slug)}`,
    lastmod: (post.updated || post.date).split('T')[0],
    changefreq: 'weekly',
    priority: 0.6,
  })
}

for (const review of reviewPages) {
  sitemapStream.write({
    url: `/movies/reviews/${encodeURIComponent(review.slug)}`,
    lastmod: review.updated ? review.updated.split('T')[0] : undefined,
    changefreq: 'monthly',
    priority: 0.5,
  })
}

sitemapStream.end()
const sitemapContent = (await streamToPromise(sitemapStream)).toString()

const sitemapPath = path.join(PUBLIC_DIR, 'sitemap.xml')
fs.writeFileSync(sitemapPath, sitemapContent)
console.log(`Sitemap generated at ${sitemapPath}`)

if (fs.existsSync(DIST_DIR)) {
  const distSitemapPath = path.join(DIST_DIR, 'sitemap.xml')
  fs.writeFileSync(distSitemapPath, sitemapContent)
  console.log(`Sitemap copied to ${distSitemapPath}`)
}

const robotsContent = `User-agent: *
Allow: /
Sitemap: ${DOMAIN}/sitemap.xml
`

const robotsPath = path.join(PUBLIC_DIR, 'robots.txt')
fs.writeFileSync(robotsPath, robotsContent)
console.log(`Robots.txt generated at ${robotsPath}`)

if (fs.existsSync(DIST_DIR)) {
  const distRobotsPath = path.join(DIST_DIR, 'robots.txt')
  fs.writeFileSync(distRobotsPath, robotsContent)
  console.log(`Robots.txt copied to ${distRobotsPath}`)
}
