# B 站素材提取工具

配套文档：[docs/extraction.md](../docs/extraction.md)

只做一件事：把 B 站视频里的音轨、画面文字取出来，变成可校对的时间线。语料归纳不在脚本里。

## 依赖

- macOS（用到 AVFoundation、Vision、AppKit）
- `swiftc`：随 Xcode Command Line Tools 提供
- `node` ≥ 18（用内置 `fetch`）
- `afconvert`：系统自带

不需要 `yt-dlp`、`ffmpeg`、Python。

## 用法

```bash
# 1. 下载音轨和 480P 视频
node tools/fetch.mjs BV1W3bK6cEYW episodes/ep01

# 2. 音轨转 16 kHz 单声道 WAV（后续接 ASR 或听音校对）
afconvert -f WAVE -d LEI16@16000 -c 1 episodes/ep01/audio.m4a episodes/ep01/audio.wav

# 3. 编译 OCR 和抽帧工具
swiftc -O tools/ocr.swift -o /tmp/ce-ocr
swiftc -O tools/frame.swift -o /tmp/ce-frame

# 4. 逐秒 OCR。长视频可以按时间段拆成多个进程并行。
/tmp/ce-ocr episodes/ep01/video.mp4 episodes/ep01/ocr-a.jsonl 1.0 0 200 &
/tmp/ce-ocr episodes/ep01/video.mp4 episodes/ep01/ocr-b.jsonl 1.0 195 400 &
wait

# 5. 合并成时间线
node tools/timeline.mjs episodes/ep01/ocr-*.jsonl > episodes/ep01/timeline.txt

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
  ocr-a.jsonl    # 每行 {"t": 秒, "text": ["识别到的行"]}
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
- **合并**：同一秒取一条；连续相同文本且间隔 ≤ 2 秒合并成一段。

这些参数是第 1 集验证过的。换系列或换字幕样式时，先看时间线再调。
