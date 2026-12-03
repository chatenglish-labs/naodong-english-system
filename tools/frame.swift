import Foundation
import AVFoundation
import AppKit

// 抽单帧，用于回看 OCR 结果、校对台词和音标。
// 用法：frame <video> <seconds> <out.jpg>
// 编译：swiftc -O tools/frame.swift -o /tmp/ce-frame

let args = CommandLine.arguments
guard args.count >= 4 else {
    FileHandle.standardError.write("usage: frame <video> <seconds> <out.jpg>\n".data(using: .utf8)!)
    exit(2)
}

let url = URL(fileURLWithPath: args[1])
guard let seconds = Double(args[2]), seconds.isFinite, seconds >= 0 else {
    FileHandle.standardError.write("invalid seconds\n".data(using: .utf8)!)
    exit(2)
}
let out = URL(fileURLWithPath: args[3])

let asset = AVURLAsset(url: url)
let generator = AVAssetImageGenerator(asset: asset)
generator.appliesPreferredTrackTransform = true
generator.requestedTimeToleranceBefore = .zero
generator.requestedTimeToleranceAfter = .zero

do {
    let cg = try generator.copyCGImage(at: CMTime(seconds: seconds, preferredTimescale: 600), actualTime: nil)
    let rep = NSBitmapImageRep(cgImage: cg)
    guard let data = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.8]) else {
        FileHandle.standardError.write("encode failed\n".data(using: .utf8)!)
        exit(1)
    }
    try data.write(to: out)
    print("saved \(out.path)")
} catch {
    FileHandle.standardError.write("error: \(error)\n".data(using: .utf8)!)
    exit(1)
}
