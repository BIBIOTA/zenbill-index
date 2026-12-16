import CoreGraphics
import Foundation
import ImageIO
import Vision

enum OCRError: Error {
    case invalidImage(String)
    case noText(String)
}

func recognize(path: String) throws -> [String] {
    let url = URL(fileURLWithPath: path) as CFURL
    guard let source = CGImageSourceCreateWithURL(url, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
        throw OCRError.invalidImage(path)
    }

    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    request.recognitionLanguages = ["zh-Hant", "en-US"]

    let handler = VNImageRequestHandler(cgImage: image, options: [:])
    try handler.perform([request])

    let observations = (request.results ?? []).sorted { left, right in
        let verticalDelta = left.boundingBox.midY - right.boundingBox.midY
        if abs(verticalDelta) > 0.005 {
            return verticalDelta > 0
        }
        return left.boundingBox.minX < right.boundingBox.minX
    }
    let lines = observations.compactMap { $0.topCandidates(1).first?.string }
    if lines.isEmpty {
        throw OCRError.noText(path)
    }
    return lines
}

do {
    guard CommandLine.arguments.count > 1 else {
        exit(2)
    }
    for path in CommandLine.arguments.dropFirst() {
        for line in try recognize(path: path) {
            print(line)
        }
    }
} catch {
    exit(3)
}
