import CoreGraphics
import Foundation
import Testing

@testable import PhotoAppCore

@Suite("アシスト線・倍率・ピント")
struct GeometryTests {
  /// iPhone 16 Pro での写真の枠（ポイント）。
  private let frame = CGSize(width: 402, height: 536)

  @Test("アシスト線と点は写真の枠に収まる", arguments: CompositionPreset.food)
  func guideFitsFrame(preset: CompositionPreset) {
    let geometry = preset.guide.geometry(in: frame)
    let bounds = CGRect(origin: .zero, size: frame)
    #expect(bounds.contains(geometry.lines.boundingBoxOfPath.insetBy(dx: 0.01, dy: 0.01)))
    #expect(!geometry.dots.isEmpty)
    #expect(geometry.dots.allSatisfy(bounds.contains))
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
    let box = Guide.cCurve.geometry(in: frame).lines.boundingBoxOfPath
    #expect(box.minX < frame.width * 0.05)
    #expect(box.maxX < frame.width * 0.9)
  }

  @Test("見た目の倍率をカメラの倍率に変換し、対応範囲に収める")
  func zoomConversion() {
    #expect(deviceZoomFactor(display: 2, displayMultiplier: 0.5, supported: 1...20) == 4)
    #expect(deviceZoomFactor(display: 2, displayMultiplier: 1, supported: 1...20) == 2)
    #expect(deviceZoomFactor(display: 2, displayMultiplier: 0.5, supported: 1...3) == 3)
  }

  @Test("主役の位置は写真の内側にある", arguments: CompositionPreset.food)
  func subjectInsidePhoto(preset: CompositionPreset) {
    #expect(
      CGRect(x: 0.1, y: 0.1, width: 0.8, height: 0.8).contains(preset.guide.subject))
  }

  @Test("縦向きの写真の座標を、横向きのセンサーの座標に直す")
  func focusDevicePoint() {
    func device(_ x: Double, _ y: Double) -> CGPoint {
      Focus(point: CGPoint(x: x, y: y), isChosen: true).devicePoint
    }
    #expect(device(1, 0) == CGPoint(x: 0, y: 0))
    #expect(device(0, 0) == CGPoint(x: 0, y: 1))
    #expect(device(0.25, 1) == CGPoint(x: 1, y: 0.75))
  }
}
