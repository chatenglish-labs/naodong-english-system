# B 站素材提取工具

配套文档：[docs/extraction.md](../docs/extraction.md)

只做一件事：把 B 站视频里的音轨、画面文字取出来，变成可校对的时间线。语料归纳不在脚本里。

## 依赖

- macOS（用到 AVFoundation、Vision、AppKit）
- `swiftc`：随 Xcode Command Line Tools 提供
- `node` ≥ 24（内置 `fetch`、`Headers.getSetCookie`、超时信号；与本机验证环境一致）
- `afconvert`：系统自带

不需要 `yt-dlp`、`ffmpeg`、Python。

## 用法

```bash
# 1. 下载音轨和 480P 视频
node tools/fetch.mjs BV1W3bK6cEYW /tmp/ep01-fetch
# 多 P 时显式传第几个 P：node tools/fetch.mjs <BV号> <空目录> <分P号>
# 核对 meta 的 bvid / page / cid / duration 后，将媒体放到本地 episodes/ep01/。
# meta.json 经核对后入库，CDN 临时签名 URL 不入库。

# 2. 音轨转 16 kHz 单声道 WAV（后续接 ASR 或听音校对）
afconvert -f WAVE -d LEI16@16000 -c 1 episodes/ep01/audio.m4a episodes/ep01/audio.wav

# 3. 编译 OCR 和抽帧工具
swiftc -O tools/ocr.swift -o /tmp/ce-ocr
swiftc -O tools/frame.swift -o /tmp/ce-frame

# 4. 完整覆盖本集；新集把 774 换成 meta.json 的 duration。
# 分片时每段均须成功，不要只用 wait 的最后一个退出码判断全部成功。
/tmp/ce-ocr episodes/ep01/video.mp4 episodes/ep01/ocr-full.jsonl 1 0 774

# 5. 按完整时长与采样间隔验证，成功后才替换时间线
node tools/timeline.mjs 774 1 episodes/ep01/ocr-full.jsonl > /tmp/ep01-timeline.txt &&
  cp /tmp/ep01-timeline.txt episodes/ep01/timeline.txt

# 6. 回看某一帧，校对 OCR 误识别
/tmp/ce-frame episodes/ep01/video.mp4 762 /tmp/frame-762.jpg
/tmp/ce-ocr --image /tmp/frame-762.jpg
```

## 输出

```
<输出目录>/
  audio.m4a      # 原始音轨
  audio.wav      # 16 kHz 单声道
  video.mp4      # 480P avc
  meta.json      # bvid、cid、标题、时长、选中流的信息
  ocr-full.jsonl # 每行 {"t": 秒, "text": ["过滤后的行"], "rawText": ["原始识别行"]}
  timeline.txt   # 合并后的时间线
```

视频、音频、JSONL 不进库；`timeline.txt` 和 `meta.json` 提交，作为该集的提取记录。

## 脚本里写死的判断

- **清晰度**：优先 480P（`id=32`）的 avc（`codecid=7`），文件小，烧录字幕仍然清楚。
- **音轨**：选码率最高的一条。
- **风控**：直接调 API 返回 412，先访问视频页拿 `buvid3` 等 cookie 再调。
- **403**：下载必须带 `Range: bytes=0-` 和 `Referer`；失败依次尝试 `backupUrl`。
- **OCR**：`accurate` 级别，语言 `zh-Hans` + `en-US`，开启语言纠正，画面宽度限制 1280。
- **过滤**：包含 `脑洞部长`、`bilibili`、`STATUS`、`RUNNING`、`ACTIVE`、`COMPLETE` 的行整行丢弃；整行等于 `www`、`ENGI`、`ENGL`、`ENGLISH LEARNING SYSTEM` 等界面框架文字时也丢弃。
- **保全**：原始识别留在 `rawText`，时间线优先使用原文；过滤不再丢失唯一证据。
- **合并**：保留小数时间，重叠时间点取并集；连续相同文本按采样间隔合并。完整采样缺失、错误记录和坏 JSON 会以非零退出，输出不会冒充完整时间线。
- **失败**：OCR 单帧失败记录时间和错误，整次返回非零；输出写失败也报错。下载有超时、备用地址、长度核对和临时文件，不覆盖已有结果目录。

自检：`node --test tools/*.test.mjs`；Swift 编译后用短区间验证输出，参数非法或不可读视频应返回非零。

这些参数是第 1 集验证过的。换系列或换字幕样式时，先看时间线再调。
