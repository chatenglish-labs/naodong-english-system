import Foundation
import Vision
import AppKit
import AVFoundation

// 逐帧 OCR：把烧录字幕、教学卡片识别成 JSONL 时间线。
// 用法：
//   ocr <video> <out.jsonl> [step] [start] [end]
//   ocr --image <file.jpg>
// 编译：swiftc -O tools/ocr.swift -o /tmp/ce-ocr

let dropPatterns = ["脑洞部长", "bilibili", "STATUS", "RUNNING", "ACTIVE", "COMPLETE"]
// 界面框架文字：整行等于这些值时丢弃，避免混进语料。
let dropExact = [
    "www", ".www", "ENGI", "ENGL", "ENGLISH",
    "ENGLISH LEARNING SYSTEM", "O ENGLISH LEARNING SYSTEM", "◎ ENGLISH LEARNING SYSTEM",
]

func ocr(cg: CGImage) throws -> [String] {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["zh-Hans", "en-US"]
    request.usesLanguageCorrection = true
    let handler = VNImageRequestHandler(cgImage: cg, options: [:])
    try handler.perform([request])
    let observations = request.results ?? []
    return observations.compactMap { $0.topCandidates(1).first?.string }
}

func shouldDrop(_ text: String) -> Bool {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty { return true }
    if dropExact.contains(trimmed) { return true }
    return dropPatterns.contains { trimmed.contains($0) }
}

let args = CommandLine.arguments

if args.count >= 3 && args[1] == "--image" {
    guard let image = NSImage(contentsOfFile: args[2]) else {
        FileHandle.standardError.write("cannot open image\n".data(using: .utf8)!)
        exit(2)
    }
    var rect = CGRect(origin: .zero, size: image.size)
    guard let cg = image.cgImage(forProposedRect: &rect, context: nil, hints: nil) else {
        FileHandle.standardError.write("cannot decode image\n".data(using: .utf8)!)
        exit(2)
    }
    print(try ocr(cg: cg).joined(separator: "\n"))
    exit(0)
}

guard args.count >= 3 else {
    FileHandle.standardError.write(
        "usage: ocr <video> <out.jsonl> [step] [start] [end]\n       ocr --image <file>\n".data(using: .utf8)!
    )
    exit(2)
}

let videoURL = URL(fileURLWithPath: args[1])
let outURL = URL(fileURLWithPath: args[2])
let step = args.count >= 4 ? (Double(args[3]) ?? .nan) : 1.0
let start = args.count >= 5 ? (Double(args[4]) ?? .nan) : 0.0
let endArg = args.count >= 6 ? (Double(args[5]) ?? .nan) : -1.0

let asset = AVURLAsset(url: videoURL)
let duration = CMTimeGetSeconds(asset.duration)
let end = endArg == -1 ? duration : min(endArg, duration)
guard step.isFinite, step > 0, start.isFinite, start >= 0,
      endArg.isFinite, duration.isFinite, duration > 0, end > start else {
    FileHandle.standardError.write("invalid step/start/end or unreadable video\n".data(using: .utf8)!)
    exit(2)
}

let generator = AVAssetImageGenerator(asset: asset)
generator.appliesPreferredTrackTransform = true
generator.requestedTimeToleranceBefore = CMTime(seconds: 0.1, preferredTimescale: 600)
generator.requestedTimeToleranceAfter = CMTime(seconds: 0.1, preferredTimescale: 600)
generator.maximumSize = CGSize(width: 1280, height: 720)

var lines: [String] = []
var failures = 0
var t = start
while t < end {
    autoreleasepool {
        do {
            let cg = try generator.copyCGImage(at: CMTime(seconds: t, preferredTimescale: 600), actualTime: nil)
            let rawText = try ocr(cg: cg)
            let texts = rawText.filter { !shouldDrop($0) }
            let record: [String: Any] = ["t": t, "text": texts, "rawText": rawText]
            if let data = try? JSONSerialization.data(withJSONObject: record, options: []),
               let line = String(data: data, encoding: .utf8) {
                lines.append(line)
            }
        } catch {
            failures += 1
            let record: [String: Any] = ["t": t, "text": [], "error": String(describing: error)]
            if let data = try? JSONSerialization.data(withJSONObject: record),
               let line = String(data: data, encoding: .utf8) { lines.append(line) }
            FileHandle.standardError.write("frame failed t=\(t): \(error)\n".data(using: .utf8)!)
        }
    }
    t += step
}

try lines.joined(separator: "\n").write(to: outURL, atomically: true, encoding: .utf8)
print("frames=\(lines.count) failed=\(failures) duration=\(duration)")
if failures > 0 { exit(1) }
