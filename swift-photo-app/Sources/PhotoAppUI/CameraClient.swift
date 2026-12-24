import Foundation
import SwiftUI

public enum CameraError: Error, Equatable {
  case denied
  case unavailable(String)
}

/// カメラに対してアプリが必要とする操作だけをまとめたもの。
public protocol CameraClient: Sendable {
  func start() async throws(CameraError)
  /// `display` は標準カメラアプリの表記での倍率。
  func setZoom(display: Double)
  /// 明るさの補正（EV）。0 で自動の明るさに戻る。
  func setExposure(_ value: Double)
  func capture() async throws -> Data
  @MainActor func makePreview() -> AnyView
}

/// カメラのないシミュレータなどで使う、同梱の写真を返すカメラ。
public struct DemoCamera: CameraClient {
  public init() {}

  public func start() async throws(CameraError) {}
  public func setZoom(display: Double) {}
  public func setExposure(_ value: Double) {}

  public func capture() async throws -> Data {
    guard let photo = BundledPhotos.data("donburi") else {
      throw CameraError.unavailable("サンプル写真がありません")
    }
    return photo
  }

  @MainActor public func makePreview() -> AnyView {
    AnyView(FillImage(image: BundledPhotos.image("donburi")))
  }
}
