import { useEffect } from 'react'

const SITE_URL = 'https://linfairwool.cn'

/**
 * URL 规范化：Cloudflare Pages 会把所有非首页路由的**无斜杠形式 308** 到带斜杠版本
 * （实测 /about → 308 → /about/、/blog/blog-1 → 308 → /blog/blog-1/）。
 * 因此 canonical / og:url 必须指向带斜杠的 200 版本，否则每爬一页多一跳，
 * 且 canonical 指向的是一个重定向 URL（2026-11-13 周检修复）。
 */
export function normalizePath(path: string): string {
  if (!path || path === '/') return '/'
  const clean = path.split('?')[0].split('#')[0]
  return clean.endsWith('/') ? clean : clean + '/'
}

function pageType(path: string): string {
  if (/^\/blog\/blog-/.test(path)) return 'article'
  if (/^\/products\/.+/.test(path)) return 'product'
  return 'website'
}

// ─────────────────────────────────────────────────────────────────────────────
// SERP 标题/摘要裁剪（2026-11-22 重写，解决周检 M-N1）
// 旧实现的两个缺陷：① 贪心拼段时首段超长就 break，导致 81/93 页丢失 '| LINFAIR'
// ② 在最后一个空格硬切，产生 "…Quiet" / "…reaches your" 这类虚词悬空与半句。
// 新规则：品牌后缀作为锚点先预留；正文在词边界/标点处截断；末尾虚词逐个剔除；
// 描述优先在完整句号处收尾。scripts/fix-head.mjs 有完全同步的静态版实现。
// ─────────────────────────────────────────────────────────────────────────────

/** 悬空虚词：作为标题/摘要最后一个词时读起来不完整，需继续向前截断 */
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

const toWords = (s: string) => s.split(/\s+/).filter(Boolean)
function endsWithStopword(s: string): boolean {
  const last = toWords(s).pop() || ''
  return STOPWORDS.has(last.toLowerCase().replace(/[^a-z]/g, ''))
}

/** 去掉尾部残标点，并反复剔除末尾虚词，直到最后一个词是实词 */
function tidy(s: string, minWords = 3): string {
  let out = s.replace(/[\s,;:.!?\-–—&/|]+$/, '')
  const w = toWords(out)
  while (w.length > minWords && endsWithStopword(w.join(' '))) {
    w.pop()
    out = w.join(' ').replace(/[\s,;:.!?\-–—&/|]+$/, '')
  }
  return out
}

export function capTitle(raw: string, max = 60): string {
  if (raw.length <= max) return raw
  const segs = raw.split(' | ')
  const isBrandTail = segs.length > 1 && /LINFAIR/.test(segs[segs.length - 1])
  const suffix = isBrandTail ? ' | ' + segs[segs.length - 1] : ''
  const main = isBrandTail ? segs.slice(0, -1).join(' | ') : raw
  const budget = max - suffix.length
  if (main.length <= budget) return main + suffix

  // 1) 优先在标点（? . : ; ,）后截断，要求至少保留 45% 预算的正文
  const puncts: number[] = []
  for (let i = 0; i < main.length && i < budget; i++) {
    if (!/[?.!:;,]/.test(main[i])) continue
    if (i + 1 < budget * 0.45) continue
    // 数字中的千分位逗号（如 1,792）不是分句点，否则会切出 "... What 1" 这种半截标题
    if (main[i] === ',' && /\d/.test(main[i - 1] ?? '') && /\d/.test(main[i + 1] ?? '')) continue
    puncts.push(i + 1)
  }
  // 2) 否则退到词边界
  const at = puncts.length ? puncts[puncts.length - 1] : main.lastIndexOf(' ', budget)
  let cut = main.slice(0, at > 0 ? at : budget)
  cut = tidy(cut)
  return cut + suffix
}

export function capDesc(raw: string, max = 160): string {
  if (raw.length <= max && /[.!?]$/.test(raw.trim())) return raw
  const cut = raw.slice(0, max)
  // 1) 最后一句完整句号（后接空格或到末尾）。
  //    必须有下限：首句过短时（如 "Contact LINFAIR for quotes." 只有 44 字符）
  //    宁可退到逗号处，也不能把 160 字符的摘要砍成 40 字符（2026-11-23 修）。
  const minSentence = max * 0.55
  const sentences: number[] = []
  for (let i = 0; i < cut.length - 1; i++) {
    if (/[.!?]/.test(cut[i]) && (cut[i + 1] === ' ' || i === cut.length - 1) && i + 1 >= minSentence) sentences.push(i + 1)
  }
  // 2) 退到逗号/分号/冒号（要求 ≥ 60% 长度）
  const clauses: number[] = []
  for (let i = 0; i < cut.length - 1; i++) {
    if (/[,;:]/.test(cut[i]) && i + 1 >= max * 0.6) clauses.push(i + 1)
  }
  const at = sentences.length ? sentences[sentences.length - 1]
    : clauses.length ? clauses[clauses.length - 1]
      : cut.lastIndexOf(' ', max)
  let out = tidy(cut.slice(0, at > 0 ? at : max), 5)
  // 3) 原文被截断且未以句号收尾 → 补句末标点，杜绝半句
  if (raw.length > max && !/[.!?]$/.test(out)) out += '.'
  return out
}

/** 统一维护 robots meta：正常页 index, follow；空态页 noindex, nofollow。
 * 旧逻辑直接 remove() 会把模板里的 robots meta 从预渲染 DOM 里删掉（2026-11-13 修复）。 */
export function setRobotsMeta(content: 'index, follow' | 'noindex, nofollow') {
  let el = document.querySelector<HTMLMetaElement>('meta[name="robots"]')
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute('name', 'robots')
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

/**
 * 同步 OG / Twitter 卡片。
 * 修复前所有内页的 og:url 都指向首页、og:title 用首页通用文案——
 * 任何一次社交分享看到的都是"首页"而不是当前文章/产品。
 */
export function syncSocialMeta(opts: { url: string; title?: string; description?: string; type?: string; image?: string }) {
  const setMeta = (key: string, attr: 'property' | 'name', value?: string) => {
    if (!value) return
    let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`)
    if (!el) {
      el = document.createElement('meta')
      el.setAttribute(attr, key)
      document.head.appendChild(el)
    }
    el.setAttribute('content', value)
  }
  setMeta('og:url', 'property', opts.url)
  setMeta('og:type', 'property', opts.type || pageType(opts.url))
  setMeta('og:title', 'property', opts.title)
  setMeta('og:description', 'property', opts.description)
  // 内页必须带自己的分享图，否则社交平台抓到的是全站统一的 logo
  setMeta('og:image', 'property', opts.image)
  setMeta('twitter:url', 'name', opts.url)
  setMeta('twitter:title', 'name', opts.title)
  setMeta('twitter:description', 'name', opts.description)
  setMeta('twitter:image', 'name', opts.image)
}

/**
 * 设置当前页面的 document.title、canonical 链接与 meta description（SEO/GEO 优化）
 * @param title 页面标题（如 "About Us | LINFAIR"）
 * @param path 页面路径（如 "/about"、"/blog/blog-30"，首页传 "/"）
 * @param description 可选：本页专属 meta description（预渲染时同样生效；不传则保留全局默认）
 * @param noindex 可选：为 true 时注入 <meta name="robots" content="noindex, nofollow">
 *                并移除 canonical（用于 "Post/Product Not Found" 等 200 空态页，
 *                配合周检 M1 修复，避免搜索引擎收录无意义页面）
 * 预渲染时也会生效（puppeteer 渲染后 title 与 canonical 更新）
 */
export function usePageTitle(title: string, path = '/', description?: string, noindex = false, image?: string) {
  useEffect(() => {
    const titleUse = capTitle(title)
    const descUse = description ? capDesc(description) : undefined
    document.title = titleUse
    if (noindex) {
      setRobotsMeta('noindex, nofollow')
      document.querySelector('link[rel="canonical"]')?.remove()
      return
    }
    const normalized = normalizePath(path)
    const url = `${SITE_URL}${normalized}`
    let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (!link) {
      link = document.createElement('link')
      link.setAttribute('rel', 'canonical')
      document.head.appendChild(link)
    }
    link.setAttribute('href', url)
    // 从 noindex 空态导航回正常页时，恢复可索引状态
    setRobotsMeta('index, follow')
    if (description) {
      let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]')
      if (!meta) {
        meta = document.createElement('meta')
        meta.setAttribute('name', 'description')
        document.head.appendChild(meta)
      }
      meta.setAttribute('content', capDesc(description))
    }
    // hreflang 只在首页有意义：SPA 内页会继承首页模板里的 hreflang，
    // 那等于把每一篇内页都声明成"首页的语言版本"，属错误标注。
    if (normalized !== '/') {
      document.querySelectorAll('link[rel="alternate"][hreflang]').forEach(el => el.remove())
    }
    syncSocialMeta({ url, title: titleUse, description: descUse, type: pageType(normalized), image: image ? `${SITE_URL}${image}` : undefined })
  }, [title, path, description, noindex, image])
}
