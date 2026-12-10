# 博客写作指南

这里统一记录博客文章格式、可复用文章块和交互能力。新增写作组件时，应同步更新这份文档，不再依靠旧文章反查写法。

`README.md` 位于 `content/posts` 根目录，不会被当作博客文章发布。文章按 Front Matter 的 `date`（首次发表日期）归档：2026 年的文章放在 `2026/chinese` 或 `2026/english`；2026 年以前的文章放在 `before-2026/chinese` 或 `before-2026/english`。后续年份沿用 `<年份>/chinese` 和 `<年份>/english`。`updated` 不影响归档位置。

## 新建文章

文章使用 Markdown，文件开头需要包含 Front Matter：

```yaml
---
title: "文章标题"
slug: "stable-post-slug-cn"
aliases: ["old-or-shared-slug"]
date: "2026-07-21"
updated: "2026-07-21"
summary: "用于博客列表、搜索和 SEO 的简短摘要。"
tags: ["Travel", "Food"]
category: "Experience"
image: "https://img.markxu.icu/example.jpg"
imageOverlay: true
---
```

- `title`、`date` 和 `summary` 必填。
- `slug` 建议显式填写，并在发布后保持稳定。
- `aliases` 用于兼容旧地址或中英文文章共用地址。
- Production 只为 `slug` 对应的 canonical URL 生成完整静态 HTML。无歧义的旧文件名和 `aliases` 会由 Vercel 永久重定向到 canonical URL；同时属于中英文文章的共享 alias 保留按访问者语言解析的 SPA 路由。
- 新增文章，或修改文件名、`slug`、`aliases` 后，在 `apps/web` 目录运行 `pnpm run generate:redirects`，并提交更新后的 `apps/web/vercel.json`。正式构建会校验重定向表，过期时直接提示，不会部署不完整的旧链接规则。
- `updated` 仅在文章有实质更新时填写。
- `category` 当前常用值为 `Experience`、`tech`、`essay`、`share` 和 `project`。
- `image` 是列表卡片和分享信息使用的封面图。
- `imageOverlay` 可选，设为 `true` 时会在博客文章详情页的封面背景上添加黑色半透明遮罩，适合背景较浅、需要突出标题文字的封面。
- `isDraft` 可选，设为 `true` 的文章是草稿：本地开发（`pnpm -F web dev`）可以正常浏览，但所有生产产物都会排除——构建不打包正文、不上 RSS / sitemap / 预渲染路由，也不会产生 Vercel 301 重定向，列表、归档、首页、搜索和相关文章里都不会出现。发布时删除该字段或改为 `false` 即可。

## 首页精选博客

首页「本站内容」轮播的文章列表维护在本目录的 `featured-posts.json`，和文章放在一起方便更新。每项包含 `href`、`title` 和 `image`，按数组顺序展示，最多取前 7 条；`href` 以 `-cn` 或 `-en` 结尾时只在对应语言下出现，没有后缀则两种语言都会显示。

## 普通图片

优先使用标准 Markdown 图片语法：

```md
![图片说明](https://img.markxu.icu/example.jpg)
```

图片会自动获得以下能力：

- 使用 `alt` 文本生成图片说明。
- 点击后进入灯箱查看原图。
- 根据运行环境改写为合适的图片地址。

`alt` 不要留空，它同时服务图片说明、无障碍访问和灯箱内容。

## HDR 图片

带有 Adobe HDR Gain Map（或兼容增益图）的 JPEG 使用 `HdrImage`。它会跳过会丢失 HDR 信息的 CDN 转码，正文和灯箱都直接显示保留增益图的原文件；普通图片仍按上一节的 Markdown 写法加载优化版本。

```html
<HdrImage
  src="https://img.markxu.icu/example-hdr.jpg"
  alt="夕阳照亮云层与湖面的高光"
/>
```

支持的属性：

- `src`：必填，必须指向真正包含 HDR 增益图的源文件；这个标签不会把 SDR 图片转换成 HDR。
- `alt`：建议填写，用于无障碍访问和灯箱说明；未指定 `caption` 时也会显示为图注。
- `caption`：可选，用于覆盖默认图注。写成 `caption=""` 可以只保留 `alt` 而不显示图注。

如果 HDR 图片需要放进双列网格或横向相册，可以继续使用原有 HTML 布局，并在对应图片上添加 `data-hdr`：

```html
<div class="img-grid-2">
  <img data-hdr src="https://img.markxu.icu/one-hdr.jpg" alt="HDR 图片说明" />
  <img src="https://img.markxu.icu/two-sdr.jpg" alt="普通图片说明" />
</div>
```

只有带 `HdrImage` 或 `data-hdr` 标记的图片会绕过图片转码并开启 HDR 显示范围。HDR 屏幕和兼容浏览器会显示额外高光；其他设备会自动使用 JPEG 内置的 SDR 基础图。因为 HDR 原文件通常较大，应只给确认含有增益图的图片添加标记。

## 文字环绕图片

`FloatImage` 适合把单张图片插在正文左侧或右侧，让后续文字像 Word 文档一样沿图片另一侧排版。图片仍然支持点击灯箱；在手机等窄屏上会自动恢复为整行显示。

```html
<FloatImage
  src="https://img.markxu.icu/example.jpg"
  alt="图片内容说明"
  side="left"
  width="40%"
/>
```

支持的属性：

- `src`：必填，图片地址。
- `alt`：建议填写，用于无障碍访问和灯箱说明；未指定 `caption` 时也会显示为图注。
- `side`：`left` 或 `right`，省略或填写无效值时默认为 `right`。
- `width`：可填写 `small`、`medium`、`large`，分别对应 32%、40%、48%；也可直接填写 30% 到 50% 的百分比，超出范围时会自动限制。省略时为 40%。
- `caption`：可选，用于覆盖默认图注。写成 `caption=""` 可以只保留 `alt` 而不显示图注。

标签后紧接的普通段落会环绕图片；遇到标题、代码块、引用、表格或其他图片布局时会自动结束环绕，不会跨越到下一个章节。左右连续插图时，建议在两张图之间保留足够的正文。

## 旁白便利贴

`AsideNote` 用于放置背景知识、概念解释或不打断正文叙事的旁白。内容使用与正文相同的字号和仿宋字体，并以顶部贴有半透明胶带的彩色便利贴呈现。

```md
<AsideNote color="blue" width="medium">

武汉的近代城市格局与长江、汉江的交汇关系密切。**汉口、汉阳、武昌**原本各自发展，后来共同构成今天的武汉三镇。

- 可以继续使用 Markdown 列表。
- 也可以加入[资料链接](https://example.com/)。

</AsideNote>
```

支持的属性：

- `color`：`yellow`、`orange` 或 `blue`，分别对应浅黄色、亮橙色和浅蓝色；省略时默认为 `yellow`。
- `width`：`small`、`medium`、`large` 或 `full`，分别占正文宽度的 56%、72%、86% 和 100%；省略时默认为 `full`。

开始标签之后和结束标签之前都要保留一个空行，这样内部段落、粗体、链接和列表才能继续按 Markdown 解析。组件在手机上会自动使用全宽，不会把仿宋正文压成过窄的文字列；它也会主动结束前一张环绕图片的浮动。

## 双列图片网格

适合并排比较两张图片。移动端自动退回单列，多于两张时会继续按两列换行。

```html
<div class="img-grid-2">
  <img src="https://img.markxu.icu/image-one.jpg" alt="第一张图片说明" />
  <img src="https://img.markxu.icu/image-two.jpg" alt="第二张图片说明" />
</div>
```

在 HTML 块前后各留一个空行，避免 Markdown 将它与相邻段落合并。

## 横版滚动相册

适合游记、探店和连续场景照片。手机可以触摸滑动，桌面端可以鼠标拖动；按住 `Ctrl` 滚动滚轮也可以横向浏览。拖动后不会误触灯箱，正常点击图片仍会打开原图。

```html
<div class="photo-scroll">
  <img src="https://img.markxu.icu/shop.jpg" alt="店铺门面" />
  <img src="https://img.markxu.icu/inside.jpg" alt="店内环境" />
  <img src="https://img.markxu.icu/food.jpg" alt="餐点" />
</div>
```

这一布局使用 `4:3` 横版取景框，建议放入三张或更多图片。

## 竖版滚动相册

适合菜单、海报、书籍、人物和手机截图。它仍然是横向滚动，只是每个图片卡位使用 `3:4` 竖版比例。

```html
<div class="photo-scroll-vertical">
  <img src="https://img.markxu.icu/menu-one.jpg" alt="菜单第一页" />
  <img src="https://img.markxu.icu/menu-two.jpg" alt="菜单第二页" />
  <img src="https://img.markxu.icu/menu-three.jpg" alt="菜单第三页" />
</div>
```

不要把横版和竖版图片混在同一个滚动相册中，否则 `object-fit: cover` 会裁掉较多内容。

## 网站链接卡片

`WebsiteCard` 用于在文章中介绍一个网站、个人主页或项目地址。它会显示网站截图、域名、标题和说明，并在新标签页打开链接。

```html
<WebsiteCard
  url="https://example.com/"
  title="Example"
  description="对这个网站或链接的简短说明。"
/>
```

只支持以下属性：

- `url`：必填，只接受 `http` 或 `https` 地址。
- `title`：必填，卡片主标题。
- `description`：可选，建议控制在一到两句话。

不要在属性中插入 Markdown。所有内容都会作为普通文本安全渲染。

## 视频播放器

`VideoEmbed` 支持 Bilibili 视频和 YouTube 视频、Shorts 与短链接。播放器按需加载，只保留 16:9 播放器本体，不附加标题栏或悬浮链接。

```html
<VideoEmbed
  url="https://www.bilibili.com/video/BV1ciTq6fEQ6/?p=1"
  title="视频标题"
/>
```

YouTube 也可以使用标准播放页或 `youtu.be` 短链接：

```html
<VideoEmbed url="https://www.youtube.com/watch?v=7UJ4CFRGd-U" />
```

`url` 只接受 HTTPS 的 Bilibili 视频页或 YouTube 视频地址。其他网站或无效视频地址不会生成播放器。

## 参考资料面板

适合技术文章、论文笔记和资料汇总。每个链接可以用 `data-note` 补充它与正文的关系。

```html
<ArticleReferences
  title="参考与延伸阅读"
  description="这里列出本文使用的公开资料和进一步阅读线索。"
>
  <a href="https://example.com/paper" data-note="文章采用的主要定义和背景资料。"
    >资料名称</a
  >
  <a href="https://example.com/code" data-note="相关实现与实验代码。"
    >项目代码</a
  >
</ArticleReferences>
```

也可以使用更简短的写法，让标题和说明使用默认值：

```html
<article-references>
  <a href="https://example.com/" data-note="可选说明">资料名称</a>
</article-references>
```

支持的面板属性为 `title`、`description` 和 `eyebrow`；链接说明通过 `data-note` 提供。

## 旅行路线地图

`PhotoRoute` 用于在游记中展示由照片定位生成的交互路线。路线 JSON 放在
`content/travel/routes`，文章只引用不带扩展名的稳定文件名：

```html
<PhotoRoute
  route="wuhan1"
  title="武汉的一天"
  desc="从照片定位整理的武汉探店路线与停留点。"
/>
```

支持的属性：

- `route`：必填，对应 `content/travel/routes/<route>.json`。
- `title`：可选，覆盖 JSON 内的路线标题。
- `desc`：可选，只在填写时显示；不填就没有说明行。
- `size`：可填 `half`，生成半宽的缩小地图，正文可以绕排。
- `side`：配合 `size="half"` 使用，`left`（默认）或 `right` 控制浮动方向；窄屏自动恢复整行。

```html
<PhotoRoute route="wuhan1" title="武汉的一天" size="half" side="right" />
```

预渲染时会从 JSON 生成日期、距离、路径点和 Stop 数量；路线接近视口时才会加载
MapLibre 和地图样式。普通文章不会加载地图代码。
`pnpm --dir apps/web dev` 和 `pnpm --dir apps/web build` 会自动刷新轻量路线摘要；
只需要单独刷新时可运行 `pnpm --dir apps/web generate:photo-routes`。
地图支持拖动和触摸缩放；普通滚轮继续滚动文章，`Command + 滚轮` 才缩放地图。
点击 Stop 会原地打开详情卡，不会重新居中地图。

路线 JSON 会公开精确坐标。提交前必须检查住宅、酒店、工作地点等不希望公开的位置。
大体积视频和图片仍放图床，路线 JSON 保留在 Git 中，方便跟随文章审查和回滚。

## 代码块

使用带语言名称的 Markdown 围栏代码块：

````md
```ts
export function greet(name: string) {
  return `Hello, ${name}`;
}
```
````

文章页会自动加入语法高亮、复制、换行、横向滚动和展开收起功能。语言名称应尽量准确，例如 `ts`、`tsx`、`js`、`css`、`bash`、`json`。

## 行内表情包

正文里可以直接插入评论区同款表情，语法是 `:` + `分组/名称` + `:`：

```md
这句有点好笑 :Bilibili/tv_doge: ，但又说不上哪里好笑。
```

可用分组（均取自 `apps/web/public/emotions/owo.json`，与评论区一致）：

| 分组      | 数量 | 说明               |
| --------- | ---- | ------------------ |
| Bilibili  | 21   | TV 小电视系列      |
| alu       | 306  | alu 表情包         |
| Heybox    | 96   | 小黑盒表情         |
| weisuomeng | 327 | 微缩萌表情         |
| 罗小黑    | 16   | 罗小黑表情         |

- 表情按行内排版，高度为 2.5 行（桌面约 70px），与文字垂直居中对齐；所在段落会随之变高，上下自动留出间距。
- 窄屏（≤640px）自动降为 2 行，避免表情过宽导致换行拥挤。
- 想微调大小可在 `article.css` 改 `--article-emotion-size` / `--article-emotion-size-mobile`，单位用 `lh`（等于当前行高），例如 `2.5lh` 就是两行半。
- 表情不参与图片灯箱，点击不会放大。
- 图片来自第三方 CDN，加载失败时自动隐藏，不会留下裂图或空行。
- 写错分组或名称时，token 会原样显示，方便你发现拼写问题。
- 表情不计入字数统计，也不会进入搜索引擎索引。

完整名称列表可从 `apps/web/public/emotions/owo.json` 的 `text` 字段查到。

## 数学公式

行内公式使用一对美元符号：

```md
慢启动阶段可以记作 $cwnd \leftarrow cwnd + MSS$。
```

独立公式使用两对美元符号：

```md
$$
cwnd_{next} = cwnd + \min(N, SMSS)
$$
```

只有包含公式的文章才会加载 KaTeX 样式。

## 表格列宽

普通 Markdown 表格会自动获得横向滚动容器。需要控制列宽时，在表格正上方添加 `table-widths` 注释：

```md
<!-- table-widths: 24%, 38%, 38% -->

| 类型 | 适用场景 | 说明               |
| ---- | -------- | ------------------ |
| 网格 | 两图比较 | 桌面双列，移动单列 |
| 滚动 | 连续照片 | 支持拖动和灯箱     |
```

列宽支持百分比和常见 CSS 长度表达式。列数应与表格实际列数一致。

## 新增写作组件

先判断新能力属于哪一类，再放入唯一对应的位置：

| 类型           | 示例                                   | 实现位置                                          |
| -------------- | -------------------------------------- | ------------------------------------------------- |
| 纯样式文章块   | 图片网格、提示框                       | `apps/web/src/assets/styles/article-blocks.css` |
| DOM 交互增强   | 拖动相册、图片灯箱                     | `apps/web/src/hooks/useArticleXxx.ts`           |
| 结构化 Embed   | `WebsiteCard`、`ArticleReferences` | `apps/web/src/lib/article/embeds`               |
| React 页面组件 | About 页面使用的卡片                   | `apps/web/src/components/article`               |
| 共享数据与校验 | URL、属性和展示模型                    | `apps/web/src/lib/article`                      |

新增文章块时遵守以下约定：

1. 新 class 优先使用 `article-` 前缀，避免与第三方 Markdown 样式冲突。
2. 如果需要 JavaScript 交互，建立名称明确的 `useArticleXxx` Hook，不把行为写进页面组件。
3. 如果需要读取作者提供的属性，使用 Article Embed 注册机制，不通过字符串拼接生成 HTML。
4. 如果还需要在普通页面中调用，再提供独立的 React 组件，并让两个版本共享 `lib/article` 中的模型。
5. 同步补充本 README 的复制示例、属性说明、移动端行为和无障碍要求。
6. 已经发布到文章中的 class 和属性视为内容 API，修改名称时必须兼容旧文章。
