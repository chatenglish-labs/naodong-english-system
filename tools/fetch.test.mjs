import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./fetch.mjs', import.meta.url))
function run(mode, page) {
  const root = mkdtempSync(path.join(tmpdir(), 'naodong-fetch-'))
  const mock = path.join(root, 'mock.mjs')
  const output = path.join(root, 'episode')
  writeFileSync(mock, `
    const mode = ${JSON.stringify(mode)}
    globalThis.fetch = async (url) => {
      if (url.includes('www.bilibili.com')) return new Response('video')
      if (url.includes('/view?')) return Response.json({ code: 0, data: {
        title: 'test', duration: 99, pubdate: 1700000000,
        pages: [{ page: 1, cid: 11, duration: 2, part: 'one' }, { page: 2, cid: 22, duration: 3, part: 'two' }]
      } })
      if (url.includes('/playurl?')) {
        if (!url.includes('cid=22')) throw new Error('wrong page')
        return Response.json({ code: 0, data: { dash: {
          audio: [{ id: 1, bandwidth: 100, codecs: 'aac', baseUrl: 'https://cdn/bad', backupUrl: ['https://cdn/good'] }],
          video: [{ id: 32, codecid: 7, width: 852, height: 480, base_url: 'https://cdn/good' }]
        } } })
      }
      if (mode === 'html') return new Response('<html>error</html>', { headers: { 'content-type': 'text/html' } })
      if (mode === 'partial' || url.endsWith('/bad')) {
        return new Response('ab', { status: 206, headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 0-1/4', 'content-length': '2' } })
      }
      return new Response('data', { status: 206, headers: { 'content-type': 'application/octet-stream', 'content-range': 'bytes 0-3/4', 'content-length': '4' } })
    }
  `)
  const args = ['--import', mock, script, 'BVtest123', output]
  if (page !== undefined) args.push(String(page))
  return { root, output, args, result: spawnSync(process.execPath, args, { encoding: 'utf8' }) }
}

test('多 P 要显式选择；保存所选 P 时长，不保留过期 CDN URL', () => {
  const missing = run('ok')
  const selected = run('ok', 2)
  try {
    assert.notEqual(missing.result.status, 0)
    assert.match(missing.result.stderr, /多个分 P/)
    assert.equal(selected.result.status, 0, selected.result.stderr)
    const meta = JSON.parse(readFileSync(path.join(selected.output, 'meta.json')))
    assert.equal(meta.cid, 22)
    assert.equal(meta.duration, 3)
    assert.equal(meta.audio.path, 'audio.m4a')
    assert.equal(meta.audio.url, undefined)
    assert.equal(readFileSync(path.join(selected.output, 'audio.m4a'), 'utf8'), 'data')
    const rerun = spawnSync(process.execPath, selected.args, { encoding: 'utf8' })
    assert.notEqual(rerun.status, 0)
    assert.match(rerun.stderr, /已有/)
  } finally {
    rmSync(missing.root, { recursive: true, force: true })
    rmSync(selected.root, { recursive: true, force: true })
  }
})

for (const mode of ['partial', 'html']) test(`非完整媒体不能交付（${mode}），失败后不留临时文件或 meta`, () => {
  const sample = run(mode, 2)
  try {
    assert.notEqual(sample.result.status, 0)
    for (const file of ['audio.m4a', 'audio.m4a.part', 'meta.json']) {
      assert.equal(existsSync(path.join(sample.output, file)), false)
    }
  } finally { rmSync(sample.root, { recursive: true, force: true }) }
})
