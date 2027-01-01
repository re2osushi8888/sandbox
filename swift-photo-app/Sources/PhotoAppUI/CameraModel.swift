import Foundation
import Observation
import PhotoAppCore

/// 状態を持ち、`reduce` が返した副作用を実行する。判断はすべて `reduce` に任せる。
@MainActor
@Observable
public final class CameraModel {
  public private(set) var state: CameraState
  private(set) var backdrop: Backdrop?

  @ObservationIgnored let camera: any CameraClient
  @ObservationIgnored private var isObserving = false
  @ObservationIgnored private var countdown: Task<Void, Never>?
  @ObservationIgnored private let savePhoto: @Sendable (Data) async throws -> Void
  @ObservationIgnored private let savePreferences: @Sendable (Preferences) -> Void
  /// セルフタイマーの1秒。テストでは短くする。
  @ObservationIgnored private let second: Duration

  public init(
    state: CameraState = CameraState(),
    camera: any CameraClient,
    savePhoto: @escaping @Sendable (Data) async throws -> Void,
    savePreferences: @escaping @Sendable (Preferences) -> Void = { _ in },
    second: Duration = .seconds(1)
  ) {
    self.state = state
    self.camera = camera
    self.savePhoto = savePhoto
    self.savePreferences = savePreferences
    self.second = second
  }

  /// カメラを起こす。画面が出るのを待たずに呼べる。始まったあとに呼んでも何も起きない。
  public func start() { send(.appeared) }

  func send(_ event: CameraEvent) {
    let (next, effects) = reduce(state, event)
    // 背景は確認画面では見えないので、そのあいだは作らせない。
    if (next.phase == .viewing) != (state.phase == .viewing) {
      camera.setBackdropsEnabled(next.phase != .viewing)
    }
    if next != state { state = next }
    for effect in effects { perform(effect) }
  }

  private func perform(_ effect: CameraEffect) {
    switch effect {
    case .useCamera(let side):
      camera.use(side)
    case .setZoom(let zoom, let smoothly):
      camera.setZoom(display: zoom, smoothly: smoothly)
    case .setExposure(let value):
      camera.setExposure(value)
    case .setFocus(let focus):
      camera.setFocus(focus)
    case .startCamera:
      observeCamera()
      Task { send(await startCamera()) }
    case .startCountdown:
      countdown?.cancel()
      countdown = Task {
        while !Task.isCancelled {
          try? await Task.sleep(for: second)
          // 止めたあとに残った1回が、別の状態に紛れ込まないようにする。
          guard !Task.isCancelled else { return }
          send(.countdownTicked)
        }
      }
    case .stopCountdown:
      countdown?.cancel()
      countdown = nil
    case .blink:
      camera.blink()
    case .capture:
      Task { send(await capture()) }
    case .save(let id, let photo):
      Task {
        let failure = await save { photo }
        send(failure.map { .saveFailed(id, $0) } ?? .saved(id))
      }
    case .saveToned(let id, let photo, let tone):
      Task {
        let failure = await save {
          try await Task.detached { try PhotoToner.tone(photo, mode: tone) }.value
        }
        send(failure.map { .tonedSaveFailed(id, $0) } ?? .tonedSaved(id))
      }
    case .savePreferences(let preferences):
      savePreferences(preferences)
    }
  }

  /// カメラを起こし直しても、受け取りは1度しか始めない。
  private func observeCamera() {
    guard !isObserving else { return }
    isObserving = true
    Task {
      for await _ in camera.sceneChanges { send(.sceneChanged) }
    }
    Task {
      for await backdrop in camera.backdrops { self.backdrop = backdrop }
    }
  }

  private func startCamera() async -> CameraEvent {
    do throws(CameraError) {
      try await camera.start(side: state.preset.side, zoom: state.zoom)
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
      return .captured(
        try await Task.detached { try PhotoCropper.crop(photo, aspect: PhotoFrame.aspect) }.value)
    } catch {
      return .captureFailed("撮影できませんでした。もう一度どうぞ")
    }
  }

  /// 写真を保存する。失敗したら、画面に出す理由を返す。
  private func save(_ photo: () async throws -> Data) async -> String? {
    do {
      try await savePhoto(try await photo())
      return nil
    } catch let error as PhotoLibraryError {
      return error.localizedDescription
    } catch {
      return "保存できませんでした"
    }
  }
}
