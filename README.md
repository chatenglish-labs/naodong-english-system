# Naodong English System Corpus

B 站 UP 主「脑洞部长」《穿越进英语强制学习系统里》的原始语料与提取记录。

这个仓库保存原文台词、可替换例句、词汇与音标、连读弱读、语用提示、教学卡片，以及把它们从视频里提取出来的方法和工具。

## 目录

```
docs/
  extraction.md        提取流程、工具参数、已知坑
  coverage.md          覆盖核对方法与表格模板
  open-questions.md    待确认的问题
prompts/
  extraction.md        可复用的提取提示词
episodes/
  ep01/
    README.md          本集索引与元信息
    01-content.md      内容结构 + 原始台词
    02-alternatives.md 列举与替换语料
    03-vocabulary.md   词汇 + 音标
    04-pronunciation.md 连读 + 弱读
    05-pragmatics.md   语用与文化点
    06-hints.md        教学说明提示卡
    07-coverage.md     本集覆盖核对
    timeline.txt       逐秒 OCR 合并后的时间线
    meta.json          cid、清晰度、音轨信息
tools/
  fetch.mjs            下载音轨和 480P 视频
  ocr.swift            逐秒抽帧 + Vision OCR
  timeline.mjs         合并 JSONL 成时间线
  frame.swift          抽单帧回看
```

## 状态

| 集数 | 语料 | 覆盖核对 | 备注 |
| --- | --- | --- | --- |
| 第 1 集 | 已整理 | 已补核已发现遗漏，完整性待验收 | BV1W3bK6cEYW，774 秒；见 07-coverage.md |

## 内容可信度

原文、视频里的教学说法、整理者补充是三种不同的证据。`timeline.txt` 是有噪声的 OCR 索引；分节文档是人工整理，不能只凭「已收录」认定语料无误。引用时记录提交哈希、集数、文件和条目；先看 `07-coverage.md` 的待核实项。原始人名保留，引用方可以另做适合自己的改编，不回写覆盖原文。

## 后续

- 按同一结构补第 2、3 集。
- 可能做一个静态站点展示这些语料，目录结构按「集 → 主题」切分，方便逐页渲染。

## 版权

视频、字幕、教学卡片的版权归原作者所有。本仓库只保存用于学习和研究的文字整理，不转载视频文件，不提供下载。如果原作者认为内容不宜公开，请联系删除。
