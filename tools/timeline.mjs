#!/usr/bin/env node
// 合并完整 OCR 采样；错误和缺帧必须先修复，不能静默生成「完整」时间线。
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function mergeTimeline(contents, duration, step = 1) {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(step) || step <= 0) {
    throw new Error('duration 和 step 必须是有限正数')
  }
  const records = new Map()
  for (const content of contents) {
    for (const line of content.split('\n').filter((line) => line.trim())) {
      const record = JSON.parse(line)
      const texts = record.rawText ?? record.text
      if (!Number.isFinite(record.t) || record.t < 0 || record.t >= duration ||
          !Array.isArray(texts) || texts.some((text) => typeof text !== 'string') || record.error) {
        throw new Error(`OCR 记录无效或失败：t=${record.t}`)
      }
      // 保留小数时间；重叠分片取并集，避免后一个空结果覆盖已有文字。
      const key = record.t.toFixed(6)
      const previous = records.get(key) ?? []
      records.set(key, [...new Set([...previous, ...texts])])
    }
  }
  for (let i = 0; i * step < duration - 1e-6; i++) {
    const t = i * step
    if (!records.has(t.toFixed(6))) throw new Error(`缺少采样 t=${t}，请补抽该区间`)
  }
  const merged = []
  for (const [key, texts] of [...records].sort(([a], [b]) => Number(a) - Number(b))) {
    const t = Number(key)
    const text = texts.join(' / ').replace(/\s+/g, ' ').trim()
    const last = merged.at(-1)
    if (text && last?.text === text && t - last.end <= step + 1e-6) last.end = t
    else if (text) merged.push({ start: t, end: t, text })
  }
  return merged.map(({ start, end, text }) => `[${start}-${end}] ${text}`).join('\n') + '\n'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [duration, step, ...files] = process.argv.slice(2)
  if (!files.length) {
    console.error('usage: node tools/timeline.mjs <完整时长秒> <采样间隔秒> <a.jsonl> [b.jsonl ...]')
    process.exit(2)
  }
  try {
    process.stdout.write(mergeTimeline(files.map((file) => readFileSync(file, 'utf8')), Number(duration), Number(step)))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
