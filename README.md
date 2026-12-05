# Mark 的个人网站（Mark-blog）

个人网站与博客源码，基于 Vite + React 构建，部署于 Vercel。包含博客、时间线、RSS、美化的订阅源页面、评论系统等能力。
本项目作为个人练手项目，如有bug欢迎提出！

## PageSpeed Insights

**Desktop**

![Desktop PageSpeed](./badges/pagespeed-desktop.svg)

**Mobile**

![Mobile PageSpeed](./badges/pagespeed-mobile.svg)

## Roadmap

- [X] 评论系统（Twikoo 2.0.17，关闭图片上传（可自己设置图床开启）；无头像评论者用 boring-avatars 本地生成）
- [X] 博客发布（列表 / 详情 / 搜索 / TOC）
- [X] RSS 订阅（仅博客，自动生成）
- [X] 订阅源美化（RSS 使用 HTML 代替 XSL 美化方法（部分浏览器已不支持））
- [X] SEO 优化：预渲染、元数据（OG/Twitter/Canonical）、结构化数据、Sitemap/Robots、资源提示、hreflang
- [X] 关于页面
- [X] 时间线页面
- [X] 图床接入（img.markxu.icu）
- [X] 生活页面（随笔/相册）
- [X] 影视页面（CSV 默认 + TMDB 增强切换）
- [X] 游戏页面（游玩记录，当前路由为施工页）

## 快速开始

### 本地开发

1. 安装 pnpm 与 Node（建议 LTS）
2. 克隆仓库并安装依赖
   - `pnpm install`
3. 配置环境变量
   - 复制 `apps/web/.env.example` 为 `apps/web/.env.local`
   - 在 `apps/web/.env.local` 中填写：
     - `VITE_TWIKOO_ENV_ID=<你的 Twikoo 环境 ID 或后端地址（例如 https://comments.example.com/api/twikoo）>`
     - `TMDB_API_TOKEN=<你的 TMDB Read Access Token>`（可选，用于 TMDB 增强模式，服务端使用）
     - `TMDB_API_KEY=<你的 TMDB API Key>`（可选，作为 token 的备选，服务端使用）
4. 启动与构建
   - 启动开发：`pnpm -F web dev`
   - 如需本地验证 TMDB 增强接口（`/api/tmdb`），请在 `apps/web` 目录使用 `vercel dev`
   - 生产构建：`pnpm -F web build`
   - 本地预览：`pnpm -F web preview`

### Vercel 部署

1. 从 GitHub 导入仓库
2. 将项目根目录设置为 `apps/web`
3. 构建配置
   - Install Command: `pnpm install`
   - Build Command: `pnpm build`
   - Output Directory: `dist`
4. 环境变量
   - `VITE_TWIKOO_ENV_ID`：你的 Twikoo 环境 ID 或私有部署后端地址（需指向 `/api/twikoo`）
   - `TMDB_API_TOKEN`：TMDB Read Access Token（可选，影视页增强模式）
   - `TMDB_API_KEY`：TMDB API Key（可选，作为 token 备选）
5. 绑定自定义域名（推荐），确保评论与资源可正常访问

### 影视页数据同步（豆瓣）

影视页的「看过」片单来自 `content/movies/movie.csv`，年份 / 题材 / 地区等元信息来自
`content/movies/movie-metadata.json`，两者都可以通过 [douban-cli](https://github.com/Marvae/douban-cli) 同步：

```bash
pnpm -F web movies:refresh     # 片单 + 元信息 + 评价，一次跑完
pnpm -F web movies:sync        # 只拉看过片单，合并进 movie.csv
pnpm -F web movies:metadata    # 只补年份、题材、地区、导演、片长等元信息
pnpm -F web movies:sync:dry    # 只看差异，不写文件
```

同步是**手动触发**的：没有定时任务，构建也不会去抓取，只有你运行上面的命令时才会更新数据。

首次使用需要登录（个人片单里可能包含「仅自己可见」的条目）：

```bash
npm i -g @marvae24/douban-cli
douban login    # 需要在你自己的终端里运行，会读取浏览器里已登录的豆瓣
douban whoami   # 确认登录状态
```

登录态**保存在本地 30 天**（douban-cli 的 `AUTH_CACHE_MAX_AGE_MS`），到期后重新跑一次
`douban login` 即可；豆瓣服务端也可能提前吊销登录，届时同样需要重新登录。

同步脚本的几个约定：

- **合并而非覆盖**：`movie.csv` 里以 `删除` 开头的行是手动下架标记，同步不会把它们加回来；
  导出里读不到的行（私密条目）也会原样保留，匿名运行不会让片单变少。
- **请求克制**：豆瓣限流很紧，脚本默认每页间隔 1 秒、补元信息每条间隔 1.5 秒，
  遇到限流就停下并保留已抓到的部分，下次运行从缓存继续。
- **构建不依赖登录**：Vercel / CI 环境默认跳过同步，直接发布仓库里已提交的数据，
  所以部署不需要任何豆瓣凭据。

## 使用声明

- 允许在遵循本仓库许可证的前提下，使用本代码进行个人部署与学习。
- 站点内本人创作的文字、图片等内容仅授权在本站展示，禁止在非本人站点转载、抓取或二次分发。
- 代码整体遵循仓库根目录下的 GPL-3.0 许可证（见 `LICENSE`），如有子包单独声明，以其声明为准。

## 目录结构（简要）

- `apps/web`：网站前端（Vite + React）
- `content/`：文章与时间线数据
- `packages/`：共享配置与工具（如 ESLint 配置）

---

欢迎提出 Issue 或 PR 一起完善！
仓库地址：https://github.com/MarkXuJQ/Mark-blog
