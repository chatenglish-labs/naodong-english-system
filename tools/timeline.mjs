#!/usr/bin/env node
// 把逐帧 OCR 的 JSONL 合并成可读时间线。
// 用法：node scripts/bilibili-material/timeline.mjs <a.jsonl> [b.jsonl ...] > timeline.txt

import { readFileSync } from 'node:fs'
import { basename } from 'node:path'

const files = process.argv.slice(2)
if (files.length === 0) {
  console.error('usage: node scripts/bilibili-material/timeline.mjs <a.jsonl> [b.jsonl ...]')
  process.exit(2)
}

const bySecond = new Map()
for (const file of files) {
  const content = readFileSync(file, 'utf8')
  for (const line of content.split('\n')) {
    if (!line.trim()) continue
    try {
      const record = JSON.parse(line)
      if (typeof record.t !== 'number') continue
      bySecond.set(record.t, record)
    } catch {
      // 跳过坏行
    }
  }
}

const normalize = (texts) => texts.join(' / ').replace(/\s+/g, ' ').trim()

const rows = []
for (const t of [...bySecond.keys()].sort((a, b) => a - b)) {
  const text = normalize(bySecond.get(t).text ?? [])
  if (text) rows.push({ start: t, end: t, text })
}

// 合并连续相同的文本：间隔不超过 2 秒算同一段。
const merged = []
for (const row of rows) {
  const last = merged[merged.length - 1]
  if (last && last.text === row.text && row.start - last.end <= 2) {
    last.end = row.end
  } else {
    merged.push({ ...row })
  }
}

const out = merged
  .map((row) => `[${String(row.start).padStart(3, '0')}-${String(row.end).padStart(3, '0')}] ${row.text}`)
  .join('\n')

process.stdout.write(out + '\n')
console.error(`${basename(files[0])} 等 ${files.length} 个文件，合并后 ${merged.length} 段`)
