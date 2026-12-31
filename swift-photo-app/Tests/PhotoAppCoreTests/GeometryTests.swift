import CoreGraphics
import Foundation
import ImageIO
import Testing

@testable import PhotoAppCore

@Suite("アシスト線・倍率・ピント")
struct GeometryTests {
  /// iPhone 16 Pro での写真の枠（ポイント）。
  private let frame = CGSize(width: 402, height: 402 * 4 / 3)

  @Test("点線の形は写真の枠に収まる", arguments: CompositionPreset.all)
  func outlineFitsFrame(preset: CompositionPreset) {
    let path = preset.guide.outline(in: frame)
    // 水平な線は高さ0の箱になるので、箱ではなく線があるかで確かめる。
    #expect(!path.isEmpty)
    #expect(
      CGRect(origin: .zero, size: frame).insetBy(dx: -0.01, dy: -0.01)
        .contains(path.boundingBoxOfPath))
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

  @Test("作例は構図ごとに3〜5枚あり、写真が同梱されている", arguments: CompositionPreset.all)
  func examples(preset: CompositionPreset) {
    // 集合写真はまだ写真がない。景色と自撮りは、景色と一緒に撮る作例から2枚を借りている。
    let counts: [CompositionPreset.ID: ClosedRange<Int>] = [
      .groupSelfie: 0...0, .viewSelfie: 2...5,
    ]
    #expect((counts[preset.id] ?? 3...5).contains(preset.examples.count))
    let folder = URL(filePath: #filePath).deletingLastPathComponent()
      .appending(path: "../../Sources/PhotoAppUI/Resources/Examples")
    for example in preset.examples {
      #expect(
        FileManager.default.fileExists(atPath: folder.appending(path: "\(example.id).jpg").path))
    }
  }

  @Test("折れ線の作例は、点を結ぶ線になる")
  func lineMark() {
    let path = Example.Mark.line([CGPoint(x: 0, y: 0.5), CGPoint(x: 1, y: 0.5)])
      .outline(in: CGSize(width: 100, height: 200))
    #expect(!path.isEmpty)
    #expect(path.boundingBoxOfPath == CGRect(x: 0, y: 100, width: 100, height: 0))
  }

  @Test("前面カメラで撮った写真の線は、左右を反転する")
  func outlineMirroredForFront() {
    let preview = Guide.viewSelfie.outline(in: frame).boundingBoxOfPath
    let back = Guide.viewSelfie.outline(in: frame, side: .back).boundingBoxOfPath
    let front = Guide.viewSelfie.outline(in: frame, side: .front).boundingBoxOfPath
    #expect(back == preview)
    #expect(abs(front.midX - (frame.width - preview.midX)) < 0.01)
    #expect(abs(front.midY - preview.midY) < 0.01)
    #expect(abs(front.width - preview.width) < 0.01)
  }

  @Test("前面カメラのピントは、鏡の向きの画面の位置から求める")
  func focusPointMirroredPreview() {
    let point = Guide.viewSelfie.subject
    let front = Focus(point: point, isChosen: false).devicePoint(for: .front)
    let back = Focus(point: point, isChosen: false).devicePoint(for: .back)
    #expect(front == CGPoint(x: 0.42, y: 0.3))
    #expect(back == CGPoint(x: 0.42, y: 0.7))
  }

  @Test("C構図の線は右側が開いている")
  func cCurveOpensRight() {
    let box = Guide.cCurve.outline(in: frame).boundingBoxOfPath
    #expect(box.minX < frame.width * 0.05)
    #expect(box.maxX < frame.width * 0.9)
  }

  @Test("見た目の倍率をカメラの倍率に変換し、対応範囲に収める")
  func zoomConversion() {
    #expect(deviceZoomFactor(display: 2, displayMultiplier: 0.5, supported: 1...20) == 4)
    #expect(deviceZoomFactor(display: 2, displayMultiplier: 1, supported: 1...20) == 2)
    #expect(deviceZoomFactor(display: 2, displayMultiplier: 0.5, supported: 1...3) == 3)
  }

  @Test("主役の位置は写真の内側にある", arguments: CompositionPreset.all)
  func subjectInsidePhoto(preset: CompositionPreset) {
    #expect(
      CGRect(x: 0.1, y: 0.1, width: 0.8, height: 0.8).contains(preset.guide.subject))
  }

  @Test("縦向きの写真の座標を、横向きのセンサーの座標に直す")
  func focusDevicePoint() {
    func device(_ x: Double, _ y: Double) -> CGPoint {
      Focus(point: CGPoint(x: x, y: y), isChosen: true).devicePoint(for: .back)
    }
    #expect(device(1, 0) == CGPoint(x: 0, y: 0))
    #expect(device(0, 0) == CGPoint(x: 0, y: 1))
    #expect(device(0.5, 1) == CGPoint(x: 1, y: 0.5))

    let front = Focus(point: CGPoint(x: 1, y: 0), isChosen: true).devicePoint(for: .front)
    #expect(front == CGPoint(x: 0, y: 1))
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

  @Test("比率が合っている写真は、撮ったまま返す")
  func keepsMatchingPhoto() throws {
    let photo = try makeJPEG(width: 400, height: 300, orientation: 6)
    #expect(try PhotoCropper.crop(photo, aspect: PhotoFrame.aspect) == photo)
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
