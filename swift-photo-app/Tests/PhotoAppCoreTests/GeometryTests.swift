import CoreGraphics
import Foundation
import ImageIO
import Testing

@testable import PhotoAppCore

@Suite("アシスト線・倍率・切り抜き")
struct GeometryTests {
  /// iPhone 16 Pro の画面サイズ（ポイント）。
  private let screen = CGSize(width: 402, height: 874)

  @Test("アシスト線と点は画面内に収まる", arguments: CompositionPreset.food)
  func guideFitsScreen(preset: CompositionPreset) {
    let geometry = preset.guide.geometry(in: screen)
    let bounds = CGRect(origin: .zero, size: screen)
    #expect(bounds.contains(geometry.lines.boundingBoxOfPath.insetBy(dx: 0.01, dy: 0.01)))
    #expect(!geometry.dots.isEmpty)
    #expect(geometry.dots.allSatisfy(bounds.contains))
  }

  @Test(
    "点と閉じた図形は、下の操作ボタン側で薄れる範囲にかからない", arguments: CompositionPreset.food)
  func guideStaysAboveFade(preset: CompositionPreset) {
    let geometry = preset.guide.geometry(in: screen)
    let limit = screen.height * Guide.fadeStart
    #expect(geometry.dots.allSatisfy { $0.y < limit })
    if preset.guide == .thirds {
      // 三分割は縦線が下まで伸びるので、下側の横線の位置だけを確かめる。
      #expect(screen.height * 2 / 3 < limit)
    } else {
      #expect(geometry.lines.boundingBoxOfPath.maxY < limit)
    }
  }

  @Test("上へ動かすと明るく、下へ動かすと暗くなり、0付近では0に戻る")
  func exposureDrag() {
    #expect(Exposure.dragged(from: 0, translation: -120) == 1)
    #expect(Exposure.dragged(from: 0.5, translation: 120) == -0.5)
    #expect(Exposure.dragged(from: 1, translation: 110) == 0)
    #expect(Exposure.dragged(from: 0, translation: 9999) == -2)
  }

  @Test("明るさの表記")
  func exposureLabel() {
    #expect([0.7, 0, -1.3].map(Exposure.label) == ["+0.7", "±0", "−1.3"])
  }

  @Test("作例は構図ごとに3〜5枚あり、写真が同梱されている", arguments: CompositionPreset.food)
  func examples(preset: CompositionPreset) {
    #expect((3...5).contains(preset.examples.count))
    let folder = URL(filePath: #filePath).deletingLastPathComponent()
      .appending(path: "../../Sources/PhotoAppUI/Resources/Examples")
    for example in preset.examples {
      #expect(
        FileManager.default.fileExists(atPath: folder.appending(path: "\(example.id).jpg").path))
    }
  }

  @Test("C構図の線は右側が開いている")
  func cCurveOpensRight() {
    let box = Guide.cCurve.geometry(in: screen).lines.boundingBoxOfPath
    #expect(box.minX < screen.width * 0.05)
    #expect(box.maxX < screen.width * 0.9)
  }

  @Test("見た目の倍率をカメラの倍率に変換し、対応範囲に収める")
  func zoomConversion() {
    #expect(deviceZoomFactor(display: 2, displayMultiplier: 0.5, supported: 1...20) == 4)
    #expect(deviceZoomFactor(display: 2, displayMultiplier: 1, supported: 1...20) == 2)
    #expect(deviceZoomFactor(display: 2, displayMultiplier: 0.5, supported: 1...3) == 3)
  }

  @Test("中央を縦横比どおりに切り抜く")
  func centeredCrop() {
    let source = CGSize(width: 300, height: 400)
    #expect(
      PhotoCropper.centeredCrop(of: source, aspect: 0.5)
        == CGRect(x: 50, y: 0, width: 200, height: 400))
    #expect(
      PhotoCropper.centeredCrop(of: source, aspect: 1)
        == CGRect(x: 0, y: 50, width: 300, height: 300))
  }

  @Test("横向きで記録された写真も、縦向きに直してから切り抜く")
  func cropRespectsOrientation() throws {
    let cropped = try PhotoCropper.crop(
      try makeJPEG(width: 400, height: 300, orientation: 6), aspect: 0.5)
    let source = try #require(CGImageSourceCreateWithData(cropped as CFData, nil))
    let info = try #require(
      CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any])
    #expect(info[kCGImagePropertyPixelWidth] as? Int == 200)
    #expect(info[kCGImagePropertyPixelHeight] as? Int == 400)
    #expect((info[kCGImagePropertyOrientation] as? Int ?? 1) == 1)
  }

  @Test("画像でないデータはエラーになる")
  func rejectsInvalidData() {
    #expect(throws: PhotoCropper.Failure.self) {
      try PhotoCropper.crop(Data([0, 1, 2]), aspect: 1)
    }
  }

  private func makeJPEG(width: Int, height: Int, orientation: Int) throws -> Data {
    let context = try #require(
      CGContext(
        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
        space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
    let image = try #require(context.makeImage())
    let data = NSMutableData()
    let destination = try #require(
      CGImageDestinationCreateWithData(data, "public.jpeg" as CFString, 1, nil))
    CGImageDestinationAddImage(
      destination, image, [kCGImagePropertyOrientation: orientation] as CFDictionary)
    #expect(CGImageDestinationFinalize(destination))
    return data as Data
  }
}
