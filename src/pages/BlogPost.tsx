import { useEffect } from 'react'
import { usePageTitle } from '../hooks/usePageTitle'
import { useParams, Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import Button from '../components/ui/Button'
import { useSiteData, type BlogPost as BlogPostData } from '../utils/useSiteData'
import { useLang } from '../context/LanguageContext'

// GEO: 从文章内容提取 FAQ 问答对（## FAQ 小节下 **问题** 行 + 答案段落）
function extractFaqs(content: string): { q: string; a: string }[] {
  const strip = (s: string) => s.replace(/\*\*/g, '').replace(/\[(.+?)\]\((.+?)\)/g, '$1').trim()
  const faqs: { q: string; a: string }[] = []
  let inFaq = false
  let current: { q: string; a: string } | null = null
  for (const rawLine of content.split('\n')) {
    // CRLF 兜底：部分编辑器会写入 \r\n，会让 **问题** 行的行尾断言失效
    const line = rawLine.replace(/\r$/, '')
    if (line.startsWith('## ')) {
      if (current) { faqs.push(current); current = null }
      inFaq = line.replace('## ', '').trim().toLowerCase() === 'faq'
      continue
    }
    if (!inFaq) continue
    const q = line.match(/^\*\*(.+)\*\*$/)
    if (q) {
      if (current) faqs.push(current)
      current = { q: strip(q[1]), a: '' }
    } else if (current && line.trim() && !line.startsWith('#')) {
      current.a += (current.a ? ' ' : '') + strip(line)
    }
  }
  if (current) faqs.push(current)
  return faqs.filter(f => f.q && f.a)
}

// GEO: 注入 Article + FAQPage 结构化数据（供搜索引擎与 AI 引擎抓取引用）
function BlogPostSchema({ post }: { post: BlogPostData }) {
  useEffect(() => {
    const id = 'blogpost-jsonld'
    const old = document.getElementById(id)
    if (old) old.remove()
    const d = new Date(post.date)
    const iso = isNaN(d.getTime()) ? undefined : d.toISOString()
    const img = post.image.startsWith('http') ? post.image : `https://linfairwool.cn${post.image}`
    const pageUrl = `https://linfairwool.cn/blog/${post.id}/`
    // 实体一致性（GEO）：author / publisher / isPartOf 全部回指站内 Organization 与 WebSite 的 @id，
    // 让 AI 引擎把每篇文章归到同一个品牌实体，而不是每页各自造一个 "LINFAIR Wool" 字符串。
    const ORG = { '@type': 'Organization', '@id': 'https://linfairwool.cn/#organization', name: 'LINFAIR', url: 'https://linfairwool.cn/' }
    const stripped = post.content.replace(/[#*|>\[\]()]/g, ' ')
    const article: Record<string, unknown> = {
      '@type': 'Article',
      '@id': `${pageUrl}#article`,
      headline: post.title,
      description: post.excerpt,
      image: img,
      url: pageUrl,
      author: ORG,
      publisher: {
        ...ORG,
        logo: { '@type': 'ImageObject', url: 'https://linfairwool.cn/logo.png', width: 400, height: 224 },
      },
      mainEntityOfPage: { '@type': 'WebPage', '@id': pageUrl },
      // GEO：把文章挂到站点实体下，AI 引擎更容易归因到品牌主体
      isPartOf: { '@type': 'WebSite', name: 'LINFAIR', url: 'https://linfairwool.cn/', '@id': 'https://linfairwool.cn/#website' },
      inLanguage: 'en',
      articleSection: post.category,
      isAccessibleForFree: true,
      wordCount: stripped.split(/\s+/).filter(Boolean).length,
      keywords: [
        post.category,
        'knitwear manufacturing',
        'sweater manufacturer China',
        post.title.split(/[:,?–—]/)[0].trim(),
      ].filter(Boolean).join(', '),
    }
    if (iso) { article.datePublished = iso; article.dateModified = iso }
    const faqs = extractFaqs(post.content)
    const graph: Record<string, unknown>[] = [article]
    if (faqs.length > 0) {
      graph.push({
        '@type': 'FAQPage',
        mainEntity: faqs.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
      })
    }
    // GEO/SEO：面包屑层级（Home > Blog > Article），与 ProductDetail 保持一致。
    // 用带尾斜杠的 200 URL，避免 canonical 指向 308 重定向。
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://linfairwool.cn/' },
        { '@type': 'ListItem', position: 2, name: 'Blog', item: 'https://linfairwool.cn/blog/' },
        { '@type': 'ListItem', position: 3, name: post.title, item: `https://linfairwool.cn/blog/${post.id}/` },
      ],
    })
    const script = document.createElement('script')
    script.type = 'application/ld+json'
    script.id = id
    script.textContent = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })
    document.head.appendChild(script)
    return () => {
      const el = document.getElementById(id)
      if (el) el.remove()
    }
  }, [post])
  return null
}

export default function BlogPost() {
  const { t } = useLang()
  const { id } = useParams()
  const { blogPosts } = useSiteData()
  const post = blogPosts.find((p) => p.id === id)
  // 周检 M1：未找到的文章注入 noindex（200 空态页不收录）；第 5 参传入封面图作为 og:image
  usePageTitle(post ? `${post.title} | LINFAIR` : 'Article | LINFAIR', post ? `/blog/${post.id}` : '/blog', post?.excerpt, !post, post?.image)

  if (!post) {
    return (
      <section className="py-32 bg-warm">
        <div className="container-custom text-center">
          <h1 className="text-3xl font-display font-semibold text-primary">{t('blog.notFound')}</h1>
          <p className="mt-4 text-text-light">{t('blog.notFoundDesc')}</p>
          <div className="mt-8">
            <Button to="/blog" variant="accent">{t('blog.backBtn')}</Button>
          </div>
        </div>
      </section>
    )
  }

  // Find previous and next posts by array order for continuous reading
  const postIndex = blogPosts.findIndex((p) => p.id === id)
  const prevPost = postIndex > 0 ? blogPosts[postIndex - 1] : undefined
  const nextPost = postIndex < blogPosts.length - 1 ? blogPosts[postIndex + 1] : undefined

  // Find related posts: prefer same category, fill with newest posts so every
  // article surfaces at least 2 internal links (incl. the latest guides)
  const sameCategory = post.category
    ? blogPosts.filter((p) => p.category === post.category && p.id !== post.id)
    : []
  const otherPosts = blogPosts.filter(
    (p) => p.id !== post.id && !sameCategory.includes(p)
  )
  const relatedPosts = [...sameCategory, ...otherPosts].slice(0, 2)

  // Enhanced Markdown-like rendering
  const renderContent = (text: string) => {
    const lines = text.split('\n')
    const elements: JSX.Element[] = []
    let inTable = false
    let tableRows: string[][] = []
    let inList = false
    let listItems: string[] = []

    const flushList = (key: string) => {
      if (listItems.length > 0) {
        elements.push(
          <ul key={`list-${key}`} className="text-text-light ml-6 mb-4 space-y-1 list-disc">
            {listItems.map((item, i) => (
              <li key={i} dangerouslySetInnerHTML={{ __html: renderInline(item) }} />
            ))}
          </ul>
        )
        listItems = []
      }
      inList = false
    }

    const flushTable = (key: string) => {
      if (tableRows.length > 1) {
        // First row is header, second row is separator (skip), rest are data
        const header = tableRows[0]
        const body = tableRows.slice(2)
        elements.push(
          <div key={`table-${key}`} className="overflow-x-auto my-6">
            <table className="w-full text-xs md:text-sm border-collapse">
              <thead>
                <tr className="border-b-2 border-accent/30">
                  {header.map((h, i) => (
                    <th key={i} className="text-left py-2 px-3 font-semibold text-primary">{h.trim()}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.map((row, ri) => (
                  <tr key={ri} className="border-b border-gray-100">
                    {row.map((cell, ci) => (
                      <td key={ci} className="py-2 px-3 text-text-light" dangerouslySetInnerHTML={{ __html: renderInline(cell.trim()) }} />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      }
      tableRows = []
      inTable = false
    }

    // Render inline formatting: **bold**, [link](url)
    const renderInline = (text: string): string => {
      return text
        .replace(/\*\*(.+?)\*\*/g, '<strong class="text-primary font-semibold">$1</strong>')
        .replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" class="text-accent underline hover:text-accent-dark">$1</a>')
    }

    lines.forEach((line, i) => {
      // Table detection
      if (line.startsWith('| ') || line.startsWith('|')) {
        if (!inTable) inTable = true
        const cells = line.split('|').filter((_c, idx, arr) => idx > 0 && idx < arr.length - 1)
        if (!cells.every(c => c.trim().match(/^[-:]+$/))) {
          tableRows.push(cells)
        }
        return
      } else if (inTable) {
        flushTable(`${i}`)
      }

      // List detection
      if (line.startsWith('- ')) {
        if (!inList) inList = true
        listItems.push(line.replace('- ', ''))
        return
      } else if (inList) {
        flushList(`${i}`)
      }

      // Headings
      if (line.startsWith('## ')) {
        elements.push(<h2 key={i} className="text-xl font-display font-semibold text-primary mt-8 mb-3">{line.replace('## ', '')}</h2>)
        return
      }
      if (line.startsWith('### ')) {
        elements.push(<h3 key={i} className="text-lg font-display font-semibold text-primary mt-6 mb-2">{line.replace('### ', '')}</h3>)
        return
      }

      // Empty line
      if (line.trim() === '') {
        elements.push(<div key={i} className="h-4" />)
        return
      }

      // Regular paragraph with inline formatting
      elements.push(
        <p key={i} className="text-text-light leading-relaxed mb-3" dangerouslySetInnerHTML={{ __html: renderInline(line) }} />
      )
    })

    // Flush any remaining lists or tables
    flushList('end')
    flushTable('end')

    return elements
  }

  return (
    <>
      <BlogPostSchema post={post} />
      {/* ── Breadcrumb：必须与 JSON-LD 的 BreadcrumbList 一致（Google 明确要求面包屑结构化数据有对应的可见导航） ── */}
      <nav aria-label="Breadcrumb" className="bg-warm border-b border-black/5">
        <div className="container-custom py-4 text-xs text-text-light">
          <ol className="flex flex-wrap items-center gap-2">
            <li>
              <Link to="/" className="hover:text-accent transition-colors">Home</Link>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <Link to="/blog" className="hover:text-accent transition-colors">Blog</Link>
            </li>
            <li aria-hidden="true">/</li>
            <li className="text-primary font-medium" aria-current="page">{post.title}</li>
          </ol>
        </div>
      </nav>
      {/* Hero */}
      <section className="relative py-16 md:py-24 bg-primary overflow-hidden">
        <div className="absolute inset-0">
          <img src={post.image} alt="" className="w-full h-full object-cover opacity-20" loading="eager" decoding="async" />
          <div className="absolute inset-0 bg-gradient-to-r from-primary via-primary/95 to-primary/80" />
        </div>
        <div className="container-custom relative z-10">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="max-w-3xl"
          >
            <Link to="/blog" className="text-accent text-sm hover:underline inline-flex items-center gap-1 mb-4 touch-manipulation">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
              {t('blog.back')}
            </Link>
            <div className="flex items-center gap-3 mb-3">
              <span className="text-accent text-xs tracking-wider uppercase font-medium">{post.category}</span>
              <span className="text-warm/40 text-xs">|</span>
              <span className="text-warm/40 text-xs">{post.date}</span>
            </div>
            <h1 className="text-2xl md:text-3xl lg:text-5xl font-display font-bold text-warm leading-[1.1]">
              {post.title}
            </h1>
            <p className="mt-3 md:mt-4 text-base md:text-lg text-warm/60 leading-relaxed">{post.excerpt}</p>
          </motion.div>
        </div>
      </section>

      {/* Content */}
      <section className="py-12 md:py-16 bg-warm">
        <div className="container-custom">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.2 }}
            className="max-w-3xl mx-auto bg-white rounded-2xl p-5 md:p-12 shadow-sm"
          >
            {post.content ? (
              <div className="prose prose-sm max-w-none">
                {renderContent(post.content)}
              </div>
            ) : (
              <p className="text-text-light">{post.excerpt}</p>
            )}
          </motion.div>

          {/* Previous / Next navigation for continuous reading */}
          {(prevPost || nextPost) && (
            <div className="max-w-3xl mx-auto mt-10">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                {prevPost ? (
                  <Link
                    to={`/blog/${prevPost.id}`}
                    className="group bg-white rounded-xl border border-gray-100 p-5 hover:border-accent/40 hover:shadow-md transition-all flex flex-col gap-2"
                  >
                    <span className="text-accent text-xs tracking-wider uppercase font-medium inline-flex items-center gap-1">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                      </svg>
                      Previous
                    </span>
                    <span className="text-sm font-display font-semibold text-primary leading-snug line-clamp-2 group-hover:text-accent transition-colors">
                      {prevPost.title}
                    </span>
                  </Link>
                ) : (
                  <div className="hidden sm:block" />
                )}
                {nextPost ? (
                  <Link
                    to={`/blog/${nextPost.id}`}
                    className="group bg-white rounded-xl border border-gray-100 p-5 hover:border-accent/40 hover:shadow-md transition-all flex flex-col gap-2 text-right sm:items-end"
                  >
                    <span className="text-accent text-xs tracking-wider uppercase font-medium inline-flex items-center gap-1">
                      Next
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </span>
                    <span className="text-sm font-display font-semibold text-primary leading-snug line-clamp-2 group-hover:text-accent transition-colors">
                      {nextPost.title}
                    </span>
                  </Link>
                ) : (
                  <div className="hidden sm:block" />
                )}
              </div>
            </div>
          )}

          {/* Related Posts */}
          {relatedPosts.length > 0 && (
            <div className="max-w-3xl mx-auto mt-12">
              <h3 className="text-lg md:text-xl font-display font-semibold text-primary mb-4 md:mb-6">Related Articles</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                {relatedPosts.map((rp) => (
                  <Link
                    key={rp.id}
                    to={`/blog/${rp.id}`}
                    className="bg-white rounded-xl overflow-hidden group hover:shadow-md transition-shadow"
                  >
                    <div className="aspect-[16/9] overflow-hidden">
                      <img
                        src={rp.image}
                        alt={rp.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        loading="lazy" decoding="async"
                      />
                    </div>
                    <div className="p-5">
                      <span className="text-accent text-xs tracking-wider uppercase font-medium">{rp.category}</span>
                      <h4 className="mt-1 text-base font-display font-semibold text-primary leading-snug line-clamp-2">{rp.title}</h4>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* CTA */}
      <section className="py-12 md:py-16 bg-white">
        <div className="container-custom text-center">
          <h2 className="text-xl md:text-2xl font-display font-semibold text-primary">{t('blog.relatedTitle')}</h2>
          <p className="mt-3 text-text-light max-w-lg mx-auto">
            {t('blog.relatedDesc')}
          </p>
          <div className="mt-6 flex gap-4 justify-center">
            <Button to="/contact" variant="accent">{t('blog.contactBtn')}</Button>
            <Button to="/products" variant="outline">{t('blog.viewProducts')}</Button>
          </div>
        </div>
      </section>
    </>
  )
}
