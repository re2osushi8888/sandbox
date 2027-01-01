import Foundation
import PhotoAppCore
import SwiftUI

public enum CameraError: Error, Equatable {
  case denied
  case unavailable(String)
}

/// カメラに対してアプリが必要とする操作だけをまとめたもの。
public protocol CameraClient: Sendable {
  /// `side` のカメラで始める。最初の映像から、背面を経由せずにそのカメラが映る。
  /// `zoom` は最初の映像から効く、標準カメラアプリの表記での倍率。
  func start(side: CameraSide, zoom: Double) async throws(CameraError)
  /// 背面と前面を切り替える。続けて呼ばれた倍率などの設定は、切り替えたあとのカメラに効く。
  func use(_ side: CameraSide)
  /// `display` は標準カメラアプリの表記での倍率。
  func setZoom(display: Double, smoothly: Bool)
  /// 明るさの補正（EV）。0 で自動の明るさに戻る。
  func setExposure(_ value: Double)
  func setFocus(_ focus: Focus)
  /// ライトを一瞬つけて消す。ライトがない、または使えないときは何もしない。
  func blink()
  /// ピントを選んだあとに、写している場所が大きく変わると知らせる。
  var sceneChanges: AsyncStream<Void> { get }
  /// 背景用の映像を作るかどうか。背景が見えないあいだは止めて、負荷を省く。
  func setBackdropsEnabled(_ isEnabled: Bool)
  /// 背景に敷く、ぼかした映像。
  var backdrops: AsyncStream<Backdrop> { get }
  /// 縦 3:4 の写真を撮る。枠と比率が違うときの切り抜きは呼び出し側で行う。
  func capture() async throws -> Data
  @MainActor func makePreview() -> AnyView
}

/// カメラのないシミュレータなどで使う、同梱の写真を返すカメラ。
public struct DemoCamera: CameraClient {
  public init() {}

  public func start(side: CameraSide, zoom: Double) async throws(CameraError) {}
  public func use(_ side: CameraSide) {}
  public func setZoom(display: Double, smoothly: Bool) {}
  public func setExposure(_ value: Double) {}
  public func setFocus(_ focus: Focus) {}
  public func blink() {}
  public func setBackdropsEnabled(_ isEnabled: Bool) {}
  public var sceneChanges: AsyncStream<Void> { AsyncStream { $0.finish() } }

  public var backdrops: AsyncStream<Backdrop> {
    AsyncStream { continuation in
      if let backdrop = BundledPhotos.data("center-salad").flatMap(Backdrop.init(photo:)) {
        continuation.yield(backdrop)
      }
      continuation.finish()
    }
  }

  public func capture() async throws -> Data {
    guard let photo = BundledPhotos.data("center-salad") else {
      throw CameraError.unavailable("サンプル写真がありません")
    }
    return photo
  }

  @MainActor public func makePreview() -> AnyView {
    AnyView(BundledPhoto(name: "center-salad", maxPixel: 1200))
  }
}
