#!/usr/bin/env node
// 下载 B 站视频的音轨和低清视频，供逐帧 OCR 使用。
// 用法：node scripts/bilibili-material/fetch.mjs <BV号> <输出目录>

import { mkdir, writeFile } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

const bvid = process.argv[2]
const outDir = process.argv[3]

if (!bvid || !outDir) {
  console.error('usage: node scripts/bilibili-material/fetch.mjs <BV号> <输出目录>')
  process.exit(2)
}

// 直接调 API 会返回 412（风控）。先访问视频页拿 buvid3 等 cookie，再带着调 API。
let cookieHeader = ''
async function bootstrapCookies() {
  const res = await fetch(`https://www.bilibili.com/video/${bvid}`, { headers: { 'User-Agent': UA } })
  const setCookie = res.headers.getSetCookie?.() ?? []
  cookieHeader = setCookie.map((item) => item.split(';')[0]).join('; ')
}

function baseHeaders() {
  const headers = { 'User-Agent': UA, Referer: `https://www.bilibili.com/video/${bvid}` }
  if (cookieHeader) headers.Cookie = cookieHeader
  return headers
}

async function getJson(url) {
  const res = await fetch(url, { headers: baseHeaders() })
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`)
  const json = await res.json()
  if (json.code !== 0) throw new Error(`API ${json.code}: ${json.message}`)
  return json.data
}

async function download(url, outPath) {
  // 直接 GET 会 403；带 Range: bytes=0- 返回 206，可完整下载。
  const res = await fetch(url, {
    headers: { ...baseHeaders(), Range: 'bytes=0-' },
  })
  if (!res.ok) throw new Error(`下载失败 ${res.status}`)
  await pipeline(Readable.fromWeb(res.body), createWriteStream(outPath))
}

async function downloadWithFallback(stream, outPath) {
  const urls = [stream.baseUrl, ...(stream.backupUrl ?? [])].filter(Boolean)
  let lastError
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
  return [...dash.audio].sort((a, b) => b.bandwidth - a.bandwidth)[0]
}

function pickVideo(dash) {
  // 优先 480P（id=32）的 avc 编码：文件小，烧录字幕仍然清晰。
  const avc = dash.video.filter((item) => item.codecid === 7)
  const exact = avc.find((item) => item.id === 32)
  if (exact) return exact
  const lowAvc = avc.filter((item) => item.id >= 32).sort((a, b) => a.id - b.id)[0]
  return lowAvc ?? avc[0] ?? dash.video[0]
}

await bootstrapCookies()

const view = await getJson(`https://api.bilibili.com/x/web-interface/view?bvid=${bvid}`)
const page = view.pages?.[0]
if (!page) throw new Error('没有拿到分 P 信息')

const playurl = await getJson(
  `https://api.bilibili.com/x/player/playurl?bvid=${bvid}&cid=${page.cid}&fnval=16&fourk=1&qn=32`,
)
if (!playurl.dash) throw new Error('没有 DASH 数据，可能需要登录 cookie')

const audio = pickAudio(playurl.dash)
const video = pickVideo(playurl.dash)

await mkdir(outDir, { recursive: true })
const audioPath = path.join(outDir, 'audio.m4a')
const videoPath = path.join(outDir, 'video.mp4')

const audioUrl = await downloadWithFallback(audio, audioPath)
const videoUrl = await downloadWithFallback(video, videoPath)

const meta = {
  bvid,
  cid: page.cid,
  title: view.title,
  duration: view.duration,
  page: page.page,
  audio: { id: audio.id, bandwidth: audio.bandwidth, codecs: audio.codecs, path: audioPath, url: audioUrl },
  video: { id: video.id, codecid: video.codecid, width: video.width, height: video.height, path: videoPath, url: videoUrl },
}
await writeFile(path.join(outDir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n')

console.log(`标题：${view.title}`)
console.log(`时长：${view.duration}s  cid：${page.cid}`)
console.log(`音轨：${audioPath}（${Math.round(audio.bandwidth / 1000)} kbps）`)
console.log(`视频：${videoPath}（${video.width}x${video.height}, codecid=${video.codecid}）`)
console.log(`元信息：${path.join(outDir, 'meta.json')}`)
