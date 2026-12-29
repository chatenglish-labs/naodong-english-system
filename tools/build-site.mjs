#!/usr/bin/env node
/**
 * Build static episode pages and index from episodes/epNN/page.json.
 * Usage: node tools/build-site.mjs
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const EPISODES_DIR = join(ROOT, 'episodes')
const SITE_DIR = join(ROOT, 'site')
const DIST_DIR = join(SITE_DIR, 'dist')

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Render inline markup: {{text|#jump}}, **bold**, [slot] */
function renderInline(str) {
  let out = esc(str)
  out = out.replace(/\{\{([^|}]+)\|([^}]+)\}\}/g, '<span class="hl" data-jump="$2">$1</span>')
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  out = out.replace(/\[([^\]]+)\]/g, '<span class="slot">$1</span>')
  return out
}

function renderDialogue(ep) {
  return ep.dialogue
    .map((line, i) => {
      const sp = ep.speakers[line.speaker] ?? { name: line.speaker, tone: 'accent' }
      const idx = String(i + 1).padStart(2, '0')
      const note = line.note ? `<span class="line-note">${esc(line.note)}</span>` : ''
      return `
          <div class="script-line">
            <div class="speaker tone-${esc(sp.tone)}"><span class="speaker-dot"></span>${esc(sp.name)}<span class="line-idx">${idx}</span></div>
            <div class="line-body">
              <div class="line-en">${renderInline(line.en)}${note}</div>
              <div class="line-zh">${esc(line.zh)}</div>
            </div>
          </div>`
    })
    .join('\n')
}

function renderPatternTabs(patterns) {
  const allBtn = `<button type="button" class="is-active" data-pat-btn="all">全部 ${patterns.length} 组</button>`
  const groupBtns = patterns
    .map((p, i) => `<button type="button" data-pat-btn="${i + 1}">${esc(p.tab)}</button>`)
    .join('\n            ')
  return allBtn + '\n            ' + groupBtns
}

function renderPatterns(patterns) {
  return patterns
    .map((p, i) => {
      const formula = p.formula
        .map((part) => `<span class="formula-${part.kind === 'slot' ? 'slot' : 'pill'}">${esc(part.text)}</span>`)
        .join('\n                ')
      const rows = p.rows
        .map((row) => {
          const alt = row.alt
            ? `<span class="variant-sep">/</span><span class="variant-alt">${renderInline(row.alt)}</span>`
            : ''
          return `
              <div class="pattern-row">
                <div class="pattern-zh">${esc(row.zh)}</div>
                <div class="pattern-en"><div class="variants"><span>${renderInline(row.en)}</span>${alt}</div></div>
              </div>`
        })
        .join('')
      return `
          <article class="pattern-card" id="${esc(p.id)}" data-pat-group="${i + 1}">
            <div class="pattern-top">
              <div class="pattern-formula">
                ${formula}
              </div>
              <span class="pattern-note">${esc(p.note)}</span>
            </div>
            <div class="pattern-list">${rows}
            </div>
          </article>`
    })
    .join('\n')
}

function renderCompareCol(col) {
  const examples = col.examples
    .map(
      (ex) => `
                  <div class="ex-item">
                    <div class="ex-en">${renderInline(ex.en)}</div>
                    <div class="ex-zh">${esc(ex.zh)}</div>
                  </div>`
    )
    .join('')
  return `
              <div class="compare-col">
                <div class="compare-def">${esc(col.def)}</div>
                <div class="compare-examples">${examples}
                </div>
              </div>`
}

function renderComparisons(comparisons) {
  return comparisons
    .map(
      (c) => `
          <article class="compare-card" id="${esc(c.id)}">
            <div class="compare-head">
              <span class="tag-a">${esc(c.left.label)}</span>
              <span class="tag-vs">vs</span>
              <span class="tag-b">${esc(c.right.label)}</span>
            </div>
            <div class="compare-cols">${renderCompareCol(c.left)}${renderCompareCol(c.right)}
            </div>
          </article>`
    )
    .join('\n')
}

function renderTips(tips) {
  if (!tips || tips.length === 0) return ''
  const rows = tips
    .map(
      (t) => `
            <div class="tip-row">
              <div class="tip-key">${esc(t.key)}</div>
              <div class="tip-val">
                ${renderInline(t.desc)}
                ${t.example ? `<span class="ex-inline">${esc(t.example)}</span>` : ''}
              </div>
            </div>`
    )
    .join('')
  return `
        <div class="tips-card" id="tips-box">
          <div class="tips-title">顺手记住 · ${tips.length} 个高频单点</div>
          <div class="tips-list">${rows}
          </div>
        </div>`
}

function renderVocab(vocab) {
  return vocab
    .map((group) => {
      const rows = group.items
        .map(
          (item) =>
            `<div class="vocab-row"><span class="vocab-en">${esc(item.en)}</span><span class="vocab-zh">${esc(item.zh)}</span></div>`
        )
        .join('\n              ')
      return `
          <div class="vocab-card">
            <div class="vocab-head">${esc(group.group)}</div>
            <div class="vocab-items">
              ${rows}
            </div>
          </div>`
    })
    .join('\n')
}

function renderEpNav(prev, next) {
  if (!prev && !next) return ''
  const left = prev
    ? `<a class="ep-nav-link" href="./${esc(prev.slug)}.html"><span class="ep-nav-dir">← 上一集 · EP ${String(prev.episode).padStart(2, '0')}</span><span class="ep-nav-title">${esc(prev.title)}</span></a>`
    : '<div></div>'
  const right = next
    ? `<a class="ep-nav-link is-next" href="./${esc(next.slug)}.html"><span class="ep-nav-dir">下一集 · EP ${String(next.episode).padStart(2, '0')} →</span><span class="ep-nav-title">${esc(next.title)}</span></a>`
    : '<div></div>'
  return `<nav class="ep-nav" aria-label="上下集导航">${left}${right}</nav>`
}

function fill(template, vars) {
  let out = template
  for (const [k, v] of Object.entries(vars)) {
    out = out.replaceAll(`{{${k}}}`, String(v))
  }
  return out
}

// Discover episodes with page.json
const episodes = []
for (const entry of readdirSync(EPISODES_DIR, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue
  const pagePath = join(EPISODES_DIR, entry.name, 'page.json')
  try {
    const data = JSON.parse(readFileSync(pagePath, 'utf8'))
    episodes.push(data)
  } catch {
    // Episode has no page.json yet; skip silently
  }
}

episodes.sort((a, b) => a.episode - b.episode)
mkdirSync(DIST_DIR, { recursive: true })
const ASSETS_DIR = join(SITE_DIR, 'assets')
if (existsSync(ASSETS_DIR)) {
  cpSync(ASSETS_DIR, join(DIST_DIR, 'assets'), { recursive: true })
}

const epTemplate = readFileSync(join(SITE_DIR, 'template.html'), 'utf8')
const indexTemplate = readFileSync(join(SITE_DIR, 'index-template.html'), 'utf8')

for (let i = 0; i < episodes.length; i++) {
  const ep = episodes[i]
  const epBadge = `EP ${String(ep.episode).padStart(2, '0')}`
  const vocabCount = ep.vocab.reduce((sum, g) => sum + g.items.length, 0)
  const heroCoverHtml = ep.cover
    ? `<a class="hero-cover" href="${esc(ep.source_url)}" target="_blank" rel="noopener" aria-label="在 B 站观看原片">
          <img src="./${esc(ep.cover)}" alt="第 ${ep.episode} 集视频剧照" />
          <span class="hero-cover-pill">原片 ↗</span>
        </a>`
    : ''
  const html = fill(epTemplate, {
    PAGE_TITLE: `${epBadge} · ${ep.title} · 脑洞部长英语语料`,
    EP_BADGE: epBadge,
    EP_NUM: ep.episode,
    EP_SLUG: ep.slug,
    EP_TITLE: esc(ep.title),
    EP_SUMMARY: esc(ep.summary),
    HERO_CLASS: ep.cover ? '' : ' no-cover',
    HERO_COVER_HTML: heroCoverHtml,
    PUBLISHED_AT: esc(ep.published_at),
    DURATION: esc(ep.duration),
    BVID: esc(ep.bvid),
    SOURCE_URL: esc(ep.source_url),
    STATUS_NOTE: esc(ep.status_note),
    DIALOGUE_COUNT: ep.dialogue.length,
    PATTERN_COUNT: ep.patterns.length,
    COMPARE_COUNT: ep.comparisons.length,
    VOCAB_COUNT: vocabCount,
    DIALOGUE_HTML: renderDialogue(ep),
    PATTERN_TABS_HTML: renderPatternTabs(ep.patterns),
    PATTERNS_HTML: renderPatterns(ep.patterns),
    COMPARISONS_HTML: renderComparisons(ep.comparisons),
    TIPS_HTML: renderTips(ep.tips),
    VOCAB_HTML: renderVocab(ep.vocab),
    EP_NAV_HTML: renderEpNav(episodes[i - 1], episodes[i + 1]),
  })
  writeFileSync(join(DIST_DIR, `${ep.slug}.html`), html, 'utf8')
}

const totalDialogue = episodes.reduce((sum, ep) => sum + ep.dialogue.length, 0)
const totalPatterns = episodes.reduce((sum, ep) => sum + ep.patterns.length, 0)
const totalComparisons = episodes.reduce((sum, ep) => sum + ep.comparisons.length, 0)
const latest = episodes[episodes.length - 1]

const indexCards = [...episodes]
  .reverse()
  .map((ep) => {
    const epBadge = `EP ${String(ep.episode).padStart(2, '0')}`
    const tags = ep.patterns
      .map((p) => `<span class="ep-tag">${esc(p.tab)}</span>`)
      .join('')
    const searchIndex = [
      epBadge,
      `第${ep.episode}集`,
      ep.title,
      ep.summary,
      ...ep.patterns.map((p) => p.tab),
      ...ep.comparisons.flatMap((c) => [c.left.label, c.right.label]),
    ]
      .join(' ')
      .toLowerCase()
    const thumbHtml = ep.cover
      ? `<img src="./${esc(ep.cover)}" alt="第 ${ep.episode} 集封面" loading="lazy" />`
      : `<div class="ep-thumb-fallback">
            <span class="ep-thumb-fallback-num">${epBadge} · ${esc(ep.bvid)}</span>
            <span class="ep-thumb-fallback-text">${esc(ep.title)}</span>
          </div>`
    return `
      <a class="ep-card" href="./${esc(ep.slug)}.html" data-ep="${ep.episode}" data-search="${esc(searchIndex)}">
        <div class="ep-thumb">
          ${thumbHtml}
          <span class="ep-duration-pill">${esc(ep.duration)}</span>
        </div>
        <div class="ep-content">
          <div class="ep-top">
            <div class="ep-meta">
              <span class="ep-badge">${epBadge}</span>
              <span>${esc(ep.published_at)}</span>
            </div>
            <span class="ep-stats">${ep.dialogue.length} 句台词 · ${ep.patterns.length} 组句型 · ${ep.comparisons.length} 对辨析</span>
          </div>
          <div class="ep-title-row">
            <h3 class="ep-title">${esc(ep.title)}</h3>
            <span class="ep-arrow" aria-hidden="true">→</span>
          </div>
          <p class="ep-summary">${esc(ep.summary)}</p>
          <div class="ep-tags">${tags}</div>
        </div>
      </a>`
  })
  .join('\n')

const indexHtml = fill(indexTemplate, {
  COUNT: episodes.length,
  TOTAL_DIALOGUE: totalDialogue,
  TOTAL_PATTERNS: totalPatterns,
  TOTAL_COMPARISONS: totalComparisons,
  LATEST_SLUG: latest ? esc(latest.slug) : 'index',
  LATEST_EP: latest ? String(latest.episode) : '',
  LATEST_URL: latest ? esc(latest.source_url) : '#',
  EPISODE_CARDS_HTML: indexCards,
})
writeFileSync(join(DIST_DIR, 'index.html'), indexHtml, 'utf8')

console.log(`Built ${episodes.length} episode page(s) + index.html into site/dist/`)
