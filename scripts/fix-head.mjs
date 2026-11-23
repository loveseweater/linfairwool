// 一次性修补已提交的预渲染 HTML head 元信息（2026-11-13）
// 问题：所有内页的 og:url 都指向 https://linfairwool.cn/，og:title/og:description
// 也是首页通用文案；hreflang 也在每页都指向首页。社交分享与搜索引擎看到的
// 都是"首页"，页面自身的标题/摘要完全没生效。
// 本脚本按页面自身已有的 <title> / meta description / canonical 重写 OG 与
// Twitter 卡片，并把 canonical 统一为带尾斜杠的 200 URL（无斜杠会 308 一跳）。
//
// 运行：node scripts/fix-head.mjs          干跑，只打印不写
//      node scripts/fix-head.mjs --write   实际写入
import fs from 'fs'
import path from 'path'

const ROOT = path.resolve(import.meta.dirname, '..')
const PUBLIC = path.join(ROOT, 'public')
const SITE = 'https://linfairwool.cn'
const WRITE = process.argv.includes('--write')

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue
    const p = path.join(dir, e.name)
    if (e.name === 'admin') continue          // 后台是 noindex，不需要 OG
    walk(p, acc)
    if (fs.existsSync(path.join(p, 'index.html'))) acc.push(p)
  }
  return acc
}

const escAttr = (s) => s.replace(/&(?!#?\w+;)/g, '&amp;').replace(/"/g, '&quot;')

// ── 长度裁剪（2026-11-22 重写，同步 src/hooks/usePageTitle.ts；解决周检 M-N1）──
// 旧规则：贪心拼段丢品牌 + 最后空格硬切 → 81/93 丢品牌、14 页虚词悬空、58 页半句。
// 新规则：品牌后缀锚定预留 → 正文词边界/标点截断 → 剔除末尾虚词 → 描述句号收尾。
const decodeEnt = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
const encodeEnt = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'nor', 'so', 'yet', 'for',
  'of', 'to', 'in', 'on', 'at', 'by', 'with', 'from', 'about', 'into', 'onto', 'over', 'under',
  'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'has', 'have', 'had',
  'this', 'that', 'these', 'those', 'it', 'its', 'his', 'her', 'their', 'our', 'your', 'my',
  'which', 'who', 'whom', 'whose', 'what', 'when', 'where', 'why', 'how',
  'not', 'no', 'if', 'then', 'than', 'while', 'per', 'via', 'all', 'any', 'each', 'every',
  'more', 'most', 'other', 'some', 'such', 'only', 'own', 'same', 'too', 'very', 'can', 'will', 'just',
  'telling', 'tells', 'using', 'used', 'making', 'getting', 'reaches', 'into',
])
const toWords = (s) => s.split(/\s+/).filter(Boolean)
function endsWithStopword(s) {
  const last = toWords(s).pop() || ''
  return STOPWORDS.has(last.toLowerCase().replace(/[^a-z]/g, ''))
}
function tidy(s, minWords = 3) {
  let out = s.replace(/[\s,;:.!?\-–—&/|]+$/, '')
  const w = toWords(out)
  while (w.length > minWords && endsWithStopword(w.join(' '))) {
    w.pop()
    out = w.join(' ').replace(/[\s,;:.!?\-–—&/|]+$/, '')
  }
  return out
}
function capTitle(raw, max = 60) {
  const dec = decodeEnt(raw)
  if (dec.length <= max) return raw
  const segs = dec.split(' | ')
  const isBrandTail = segs.length > 1 && /LINFAIR/.test(segs[segs.length - 1])
  const suffix = isBrandTail ? ' | ' + segs[segs.length - 1] : ''
  const main = isBrandTail ? segs.slice(0, -1).join(' | ') : dec
  const budget = max - suffix.length
  if (main.length <= budget) return encodeEnt(main + suffix)
  const puncts = []
  for (let i = 0; i < main.length && i < budget; i++) {
    if (/[?.!:;,]/.test(main[i]) && i + 1 >= budget * 0.45) puncts.push(i + 1)
  }
  const at = puncts.length ? puncts[puncts.length - 1] : main.lastIndexOf(' ', budget)
  const cut = tidy(main.slice(0, at > 0 ? at : budget))
  return encodeEnt(cut + suffix)
}
function capDesc(raw, max = 160) {
  const dec = decodeEnt(raw)
  if (dec.length <= max && /[.!?]$/.test(dec.trim())) return raw
  const cut = dec.slice(0, max)
  // 句号下限：首句过短时不要停在首句（否则 160 字符摘要会被砍成 40 字符），与 usePageTitle.ts 同步
  const minSentence = max * 0.55
  const sentences = []
  for (let i = 0; i < cut.length - 1; i++) {
    if (/[.!?]/.test(cut[i]) && (cut[i + 1] === ' ' || i === cut.length - 1) && i + 1 >= minSentence) sentences.push(i + 1)
  }
  const clauses = []
  for (let i = 0; i < cut.length - 1; i++) {
    if (/[,;:]/.test(cut[i]) && i + 1 >= max * 0.6) clauses.push(i + 1)
  }
  const at = sentences.length ? sentences[sentences.length - 1]
    : clauses.length ? clauses[clauses.length - 1]
      : cut.lastIndexOf(' ', max)
  let out = tidy(cut.slice(0, at > 0 ? at : max), 5)
  if (dec.length > max && !/[.!?]$/.test(out)) out += '.'
  return encodeEnt(out)
}

/**
 * Google Fonts 只保留一条非阻塞引用。
 * 预渲染快照里常见「preload as=style onload 转 stylesheet」+「已转好的 stylesheet」
 * 并存（前者是原写法，后者是抓取时 onload 已执行的结果），导致重复请求 + 渲染阻塞。
 */
function dedupeFontLinks(html) {
  const linkRe = /<link[^>]+fonts\.googleapis\.com\/css2\?[^>]*>/g
  const all = html.match(linkRe) || []
  if (all.length === 0) return html
  const hrefOf = (tag) => (tag.match(/href="([^"]*)"/) || [])[1]
  const isPreload = (tag) => /as="style"/.test(tag) && /onload=/.test(tag)
  const preload = all.find(isPreload)
  const blocking = all.filter(t => !isPreload(t))
  if (blocking.length === 0) return html
  if (preload) {
    // 已有非阻塞版本 → 删掉阻塞版本（含其 noscript 之外的其他重复）
    for (const tag of blocking) html = html.replace(tag, '')
  } else {
    // 只有阻塞版本 → 改写成非阻塞 + noscript 回退
    const href = hrefOf(blocking[0])
    html = html.replace(blocking[0],
      `<link rel="preload" href="${href}" as="style" onload="this.onload=null;this.rel='stylesheet'"><noscript><link rel="stylesheet" href="${href}"></noscript>`)
    for (const tag of blocking.slice(1)) html = html.replace(tag, '')
  }
  return html
}

function expectedUrl(route) {
  if (route === '/') return SITE + '/'
  return SITE + route + '/'
}

function pageType(route) {
  if (/^\/blog\/blog-\d+$/.test(route)) return 'article'
  if (/^\/products\/.+/.test(route)) return 'product'
  return 'website'
}

/**
 * Hero 图预加载（2026-11-14）：各页第 2 个 <img> 都是首屏 hero（第 1 个是 header logo），
 * 它通常就是 LCP 元素。预渲染 HTML 里没有 preload，浏览器要等 CSS 解析完才发现它，
 * 实测 /blog 的 LCP 因此拖到 2.9–4.8s。这里补 fetchpriority=high 的 preload。
 */
function preloadHeroImage(html) {
  const imgs = [...html.matchAll(/<img[^>]+src="(\/images\/[^"]+\.(?:jpg|jpeg|png|webp))"/g)].map(m => m[1])
  const hero = imgs.find(u => !/logo/i.test(u))
  if (!hero) return html
  if (new RegExp(`rel="preload"[^>]*href="${hero.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`).test(html)) return html
  const tag = `<link rel="preload" href="${hero}" as="image" fetchpriority="high">`
  return html.replace(/<head([^>]*)>/, `<head$1>${tag}`)
}

/**
 * 清掉「预加载了但本页根本没用到」的图片。
 * 首页 hero 的 preload 写在全局 head 模板里，预渲染后 92 个内页都继承了它，
 * 于是每次进内页都白下 45KB 的首页工厂图（2026-11-14 修复）。
 */
function pruneUnusedImagePreloads(html) {
  const re = /<link rel="preload" href="(\/images\/[^"]+)" as="image"[^>]*>/g
  let out = html
  for (const m of html.matchAll(re)) {
    const href = m[1]
    if (!out.includes(`src="${href}"`)) out = out.replace(m[0], '')
  }
  return out
}

const dirs = walk(PUBLIC)
const rows = []
let changedCount = 0

for (const dir of dirs) {
  const file = path.join(dir, 'index.html')
  const route = '/' + path.relative(PUBLIC, dir).split(path.sep).join('/')
  let html = fs.readFileSync(file, 'utf8')
  const before = html

  const title = (html.match(/<title>([\s\S]*?)<\/title>/) || [])[1]
  const desc = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1]
  if (!title || !desc) {
    rows.push({ route, note: 'SKIP 缺少 title/description' })
    continue
  }

  const url = expectedUrl(route)
  const type = pageType(route)
  const titleCapped = capTitle(title)
  const descCapped = capDesc(desc)

  // title / description 超长则就地重写（SERP 只展示前 60/160 字符）
  if (titleCapped !== title) {
    html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${titleCapped}</title>`)
  }
  if (descCapped !== desc) {
    html = html.replace(/<meta name="description" content="[^"]*"/, `<meta name="description" content="${descCapped}"`)
  }
  const titleUse = titleCapped
  const descUse = descCapped

  const ogImage = (html.match(/"image":\s*"(https:\/\/linfairwool\.cn\/[^"]+\.(?:jpg|jpeg|png|webp))"/) || [])[1]
    || (html.match(/<meta property="og:image" content="([^"]*)"/) || [])[1]

  // 社交平台对 WebP 支持不一致：若存在同名 JPEG 则 og:image 用 JPEG
  let ogImageUse = ogImage
  if (ogImage && ogImage.endsWith('.webp')) {
    const jpgUrl = ogImage.replace(/\.webp$/i, '.jpg')
    const localJpg = path.join(PUBLIC, jpgUrl.replace(SITE + '/', ''))
    if (fs.existsSync(localJpg)) ogImageUse = jpgUrl
  }

  const setLink = (rel, href) => {
    html = html.replace(new RegExp(`<link rel="${rel}" href="[^"]*">`), `<link rel="${rel}" href="${href}">`)
  }

  // 字体 CSS 去重（2026-11-14）：prerender 抓取的是 onload 已触发的 DOM，
  // 于是「preload 转 stylesheet」的非阻塞写法被序列化成阻塞 stylesheet，
  // 而 preload 节点还在 → 同一份 Google Fonts CSS 请求两次、且其中一次阻塞首屏。
  html = dedupeFontLinks(html)
  html = preloadHeroImage(html)
  html = pruneUnusedImagePreloads(html)
  const setMeta = (key, attr, value) => {
    const re = new RegExp(`<meta ${attr}="${key}" content="[^"]*">`)
    if (re.test(html)) html = html.replace(re, `<meta ${attr}="${key}" content="${escAttr(value)}">`)
    return re.test(html)
  }

  setLink('canonical', url)
  setMeta('og:title', 'property', titleUse)
  setMeta('og:description', 'property', descUse)
  setMeta('og:url', 'property', url)
  setMeta('og:type', 'property', type)
  if (ogImageUse) setMeta('og:image', 'property', ogImageUse)
  setMeta('twitter:title', 'name', titleUse)
  setMeta('twitter:description', 'name', descUse)
  if (ogImageUse) setMeta('twitter:image', 'name', ogImageUse)

  // hreflang 只在首页有意义；内页保留会把每页都声明成首页语言版本
  if (route !== '/') {
    html = html.replace(/\s*<link rel="alternate" hreflang="[^"]*" href="[^"]*">/g, '')
  }

  if (html !== before) {
    changedCount++
    if (WRITE) fs.writeFileSync(file, html)
  }

  const canonicalNow = (html.match(/<link rel="canonical" href="([^"]*)"/) || [])[1]
  rows.push({
    route,
    canonical: canonicalNow,
    ok: canonicalNow === url,
    og: (html.match(/<meta property="og:url" content="([^"]*)"/) || [])[1],
    type,
  })
}

const bad = rows.filter(r => r.ok === false)

// ── 首页（prerender-home.html，构建时注入 dist/index.html）同样做长度裁剪 ──
{
  const file = path.join(ROOT, 'prerender-home.html')
  if (fs.existsSync(file)) {
    let html = fs.readFileSync(file, 'utf8')
    const before = html
    const title = (html.match(/<title>([\s\S]*?)<\/title>/) || [])[1]
    const desc = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1]
    html = dedupeFontLinks(html)
    html = preloadHeroImage(html)
    html = pruneUnusedImagePreloads(html)
    if (title && desc) {
      const titleCapped = capTitle(title)
      const descCapped = capDesc(desc)
      if (titleCapped !== title) html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${titleCapped}</title>`)
      if (descCapped !== desc) html = html.replace(/<meta name="description" content="[^"]*"/, `<meta name="description" content="${descCapped}"`)
      html = html.replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${escAttr(titleCapped)}">`)
      html = html.replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${escAttr(descCapped)}">`)
      html = html.replace(/<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${escAttr(titleCapped)}">`)
      html = html.replace(/<meta name="twitter:description" content="[^"]*">/, `<meta name="twitter:description" content="${escAttr(descCapped)}">`)
      if (html !== before && WRITE) fs.writeFileSync(file, html)
      if (titleCapped !== title || descCapped !== desc) changedCount++
      rows.push({ route: '/(prerender-home)', title: titleCapped.length + 'ch', desc: descCapped.length + 'ch' })
    }
  }
}

console.log(`pages=${rows.length} changed=${changedCount} write=${WRITE}`)
rows.slice(0, 6).forEach(r => console.log(' ', r.route, '|', r.canonical, '|', r.type, r.ok === false ? '❌' : ''))
if (bad.length) {
  console.log('\n❌ canonical 不一致：')
  bad.forEach(r => console.log('  ', r.route, '->', r.canonical))
} else {
  console.log('\n✅ 所有页面 canonical 均自指（带斜杠 200 版本）')
}
