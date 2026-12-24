import Foundation
import Observation
import PhotoAppCore

/// 状態を持ち、`reduce` が返した副作用を実行する。判断はすべて `reduce` に任せる。
@MainActor
@Observable
public final class CameraModel {
  public private(set) var state: CameraState

  /// 画面の縦横比。見えていた範囲だけを写真に残すために使う。
  @ObservationIgnored var screenAspect: CGFloat = 402.0 / 874
  @ObservationIgnored let camera: any CameraClient
  @ObservationIgnored private let savePhoto: @Sendable (Data) async throws -> Void

  public init(
    state: CameraState = CameraState(),
    camera: any CameraClient,
    savePhoto: @escaping @Sendable (Data) async throws -> Void
  ) {
    self.state = state
    self.camera = camera
    self.savePhoto = savePhoto
  }

  func send(_ event: CameraEvent) {
    let (next, effects) = reduce(state, event)
    if next != state { state = next }
    for effect in effects { perform(effect) }
  }

  private func perform(_ effect: CameraEffect) {
    switch effect {
    case .setZoom(let zoom):
      camera.setZoom(display: zoom)
    case .setExposure(let value):
      camera.setExposure(value)
    case .startCamera:
      Task { send(await startCamera()) }
    case .capture:
      Task { send(await capture()) }
    case .save(let photo):
      Task { send(await save(photo)) }
    }
  }

  private func startCamera() async -> CameraEvent {
    do throws(CameraError) {
      try await camera.start()
      return .cameraStarted
    } catch {
      switch error {
      case .denied: return .cameraDenied
      case .unavailable(let message): return .cameraUnavailable(message)
      }
    }
  }

  private func capture() async -> CameraEvent {
    do {
      let photo = try await camera.capture()
      let aspect = screenAspect
      return .captured(
        try await Task.detached { try PhotoCropper.crop(photo, aspect: aspect) }.value)
    } catch {
      return .captureFailed("撮影できませんでした。もう一度どうぞ")
    }
  }

  private func save(_ photo: Data) async -> CameraEvent {
    do {
      try await savePhoto(photo)
      return .saved
    } catch let error as PhotoLibraryError {
      return .saveFailed(error.localizedDescription)
    } catch {
      return .saveFailed("保存できませんでした")
    }
  }
}
