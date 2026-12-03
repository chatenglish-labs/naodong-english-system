import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeTimeline } from './timeline.mjs'
const jsonl = (...rows) => rows.map((row) => JSON.stringify(row)).join('\n')

test('保留分秒采样和被过滤的原始文字，重叠分片不能抹掉结果', () => {
  const a = jsonl({ t: 0, text: [], rawText: ['ACTIVE vocabulary'] }, { t: 0.5, text: ['Hello'] })
  const b = jsonl({ t: 0, text: [] }, { t: 1, text: ['Hello'] })
  assert.equal(mergeTimeline([a, b], 1.5, 0.5), '[0-0] ACTIVE vocabulary\n[0.5-1] Hello\n')
})

test('缺帧、OCR 失败和坏 JSON 不能作为完整提取交付', () => {
  assert.throws(() => mergeTimeline([jsonl({ t: 0, text: [] })], 2), /缺少采样 t=1/)
  assert.throws(() => mergeTimeline([jsonl({ t: 0, text: [], error: 'decode failed' })], 1), /失败/)
  assert.throws(() => mergeTimeline(['{broken'], 1))
  assert.throws(() => mergeTimeline([jsonl({ t: 0, text: 'bad' })], 1), /无效/)
  assert.throws(() => mergeTimeline([], 1, 0), /有限正数/)
})
