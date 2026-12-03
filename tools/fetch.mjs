#!/usr/bin/env node
// 下载 B 站视频的音轨和低清视频，供逐帧 OCR 使用。
// 用法：node tools/fetch.mjs <BV号> <输出目录> [分P号]

import { mkdir, writeFile, rename, rm, stat } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

const bvid = process.argv[2]
const outDir = process.argv[3]
const pageNumber = process.argv[4] === undefined ? undefined : Number(process.argv[4])

if (!/^BV[0-9A-Za-z]+$/.test(bvid ?? '') || !outDir ||
    (pageNumber !== undefined && (!Number.isInteger(pageNumber) || pageNumber < 1))) {
  console.error('usage: node tools/fetch.mjs <BV号> <输出目录> [分P号]')
  process.exit(2)
}

// 直接调 API 会返回 412（风控）。先访问视频页拿 buvid3 等 cookie，再带着调 API。
let cookieHeader = ''
async function bootstrapCookies() {
  const res = await fetch(`https://www.bilibili.com/video/${bvid}`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(30000),
  })
  if (!res.ok) throw new Error(`视频页请求失败 ${res.status}`)
  const setCookie = res.headers.getSetCookie?.() ?? []
  cookieHeader = setCookie.map((item) => item.split(';')[0]).join('; ')
}

function baseHeaders() {
  const headers = { 'User-Agent': UA, Referer: `https://www.bilibili.com/video/${bvid}` }
  if (cookieHeader) headers.Cookie = cookieHeader
  return headers
}

async function getJson(url) {
  const res = await fetch(url, {
    headers: baseHeaders(),
    signal: AbortSignal.timeout(30000),
  })
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`)
  const json = await res.json()
  if (json.code !== 0) throw new Error(`API ${json.code}: ${json.message}`)
  return json.data
}

async function download(url, outPath) {
  const temporary = `${outPath}.part`
  try {
    const res = await fetch(url, {
      headers: { ...baseHeaders(), Range: 'bytes=0-' },
      signal: AbortSignal.timeout(300000),
    })
    if (!res.ok || !res.body) throw new Error(`下载失败 ${res.status}`)
    const contentType = res.headers.get('content-type') ?? ''
    if (/text\/|json|html/i.test(contentType)) {
      await res.body.cancel()
      throw new Error('下载返回了非媒体内容')
    }
    let expected = Number(res.headers.get('content-length')) || undefined
    if (res.status === 206) {
      const range = /^bytes 0-(\d+)\/(\d+)$/.exec(res.headers.get('content-range') ?? '')
      if (!range || Number(range[1]) + 1 !== Number(range[2])) {
        await res.body.cancel()
        throw new Error('服务器未返回完整文件范围')
      }
      expected = Number(range[2])
    }
    await pipeline(Readable.fromWeb(res.body), createWriteStream(temporary))
    const size = (await stat(temporary)).size
    if (size === 0 || (expected !== undefined && size !== expected)) {
      throw new Error('下载文件为空或长度不符')
    }
    await rename(temporary, outPath)
  } finally {
    await rm(temporary, { force: true })
  }
}

async function downloadWithFallback(stream, outPath) {
  const urls = [stream.baseUrl ?? stream.base_url, ...(stream.backupUrl ?? stream.backup_url ?? [])].filter(Boolean)
  let lastError = new Error('流没有可用的下载地址')
  for (const url of urls) {
    try {
      await download(url, outPath)
      return url
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}

function pickAudio(dash) {
  return [...(dash.audio ?? [])].sort((a, b) => b.bandwidth - a.bandwidth)[0]
}

function pickVideo(dash) {
  // 优先 480P（id=32）的 avc 编码：文件小，烧录字幕仍然清晰。
  const avc = (dash.video ?? []).filter((item) => item.codecid === 7)
  const exact = avc.find((item) => item.id === 32)
  if (exact) return exact
  const lowAvc = avc.filter((item) => item.id >= 32).sort((a, b) => a.id - b.id)[0]
  return lowAvc ?? avc[0] ?? dash.video?.[0]
}

await bootstrapCookies()

const view = await getJson(`https://api.bilibili.com/x/web-interface/view?bvid=${bvid}`)
if (view.pages?.length > 1 && pageNumber === undefined) {
  throw new Error('视频有多个分 P，请显式传入分 P 号，避免下载错集')
}
const page = view.pages?.find((item) => item.page === (pageNumber ?? 1))
if (!page) throw new Error('没有拿到指定分 P 信息')

const playurl = await getJson(
  `https://api.bilibili.com/x/player/playurl?bvid=${bvid}&cid=${page.cid}&fnval=16&fourk=1&qn=32`,
)
if (!playurl.dash) throw new Error('没有 DASH 数据，可能需要登录 cookie')

const audio = pickAudio(playurl.dash)
const video = pickVideo(playurl.dash)
if (!audio || !video) throw new Error('缺少音轨或视频流')

await mkdir(outDir, { recursive: true })
const audioPath = path.join(outDir, 'audio.m4a')
const videoPath = path.join(outDir, 'video.mp4')

// 已有提取结果不可就地覆盖，避免下载失败后混入另一集的旧文件。
for (const file of ['audio.m4a', 'video.mp4', 'meta.json']) {
  try {
    await stat(path.join(outDir, file))
  } catch (error) {
    if (error.code === 'ENOENT') continue
    throw error
  }
  throw new Error(`输出目录已有 ${file}，请使用新的空目录`)
}

await downloadWithFallback(audio, audioPath)
await downloadWithFallback(video, videoPath)

const meta = {
  bvid,
  cid: page.cid,
  title: view.title,
  duration: page.duration,
  part: page.part,
  published_at: new Date(view.pubdate * 1000).toISOString(),
  source_url: `https://www.bilibili.com/video/${bvid}?p=${page.page}`,
  fetched_at: new Date().toISOString(),
  page: page.page,
  audio: {
    id: audio.id, bandwidth: audio.bandwidth, codecs: audio.codecs, path: 'audio.m4a',
  },
  video: {
    id: video.id, codecid: video.codecid, width: video.width, height: video.height, path: 'video.mp4',
  },
}
await writeFile(path.join(outDir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n')

console.log(`标题：${view.title}`)
console.log(`时长：${page.duration}s  cid：${page.cid}`)
console.log(`音轨：${audioPath}（${Math.round(audio.bandwidth / 1000)} kbps）`)
console.log(`视频：${videoPath}（${video.width}x${video.height}, codecid=${video.codecid}）`)
console.log(`元信息：${path.join(outDir, 'meta.json')}`)
