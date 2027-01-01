import Foundation
import PhotoAppCore
import SwiftUI
import Testing

@testable import PhotoAppUI

/// 副作用の実行を、カメラと写真アプリの代わりを使って確かめる。
@MainActor
@Suite("カメラと保存の実行", .timeLimit(.minutes(1)))
struct CameraModelTests {
  @Test("起動してから撮ると、縦 3:4 の写真を1枚保存する")
  func capturesAndSaves() async throws {
    let camera = FakeCamera()
    let library = FakeLibrary()
    let model = CameraModel(camera: camera, savePhoto: library.save)
    model.start()
    model.start()
    await until { model.state.phase == .ready }
    #expect(camera.log.starts == 1)

    model.send(.shutterTapped)
    await until { model.state.shots.first?.status == .saved }
    #expect(model.state.phase == .ready)
    #expect(library.photos == [camera.photo])
  }

  @Test("始められなかったカメラは、戻ったときにやり直せる。映像の受け取りは増やさない")
  func restarts() async {
    let camera = FakeCamera()
    camera.log.startError = .unavailable("使用中")
    let model = CameraModel(camera: camera, savePhoto: { _ in })
    model.start()
    await until { model.state.phase == .unavailable("使用中") }

    camera.log.startError = nil
    model.send(.becameActive)
    await until { model.state.phase == .ready }
    #expect(camera.log.starts == 2)
    #expect(camera.log.observers == 1)
  }

  @Test("許可がないときは、その状態になる")
  func denied() async {
    let camera = FakeCamera()
    camera.log.startError = .denied
    let model = CameraModel(camera: camera, savePhoto: { _ in })
    model.start()
    await until { model.state.phase == .denied }
    #expect(camera.log.starts == 1)
  }

  @Test("撮影に失敗したら、理由を出して次を撮れる")
  func captureFails() async {
    let camera = FakeCamera()
    camera.log.captureFails = true
    let model = CameraModel(state: CameraState(phase: .ready), camera: camera, savePhoto: { _ in })
    model.send(.shutterTapped)
    await until { model.state.phase == .ready }
    #expect(model.state.notice != nil)
    #expect(model.state.shots.isEmpty)
  }

  @Test("保存に失敗したら理由を残し、やり直すと保存できる")
  func saveFailsThenRetries() async {
    let library = FakeLibrary()
    library.error = PhotoLibraryError.denied
    let model = CameraModel(
      state: CameraState(phase: .ready), camera: FakeCamera(), savePhoto: library.save)
    model.send(.shutterTapped)
    let message = PhotoLibraryError.denied.localizedDescription
    await until { model.state.shots.first?.status == .failed(message) }

    library.error = nil
    model.send(.saveRetried(0))
    await until { model.state.shots.first?.status == .saved }
    #expect(library.photos.count == 1)
  }

  @Test("整えた写真は、元とは違う写真として保存する。読めない写真なら失敗を伝える")
  func savesToned() async throws {
    let library = FakeLibrary()
    let photo = FakeCamera().photo
    let state = CameraState(
      phase: .viewing,
      shots: [
        Shot(id: 1, photo: Data([1, 2, 3]), preset: .cCurve, zoom: 2, status: .saved),
        Shot(id: 0, photo: photo, preset: .preset(.horizon), zoom: 1, status: .saved),
      ])
    let model = CameraModel(state: state, camera: FakeCamera(), savePhoto: library.save)
    for id in [0, 1] {
      model.send(.toneToggled(id))
      model.send(.tonedSaveTapped(id))
    }
    await until { model.state.shots.allSatisfy { $0.tonedStatus != .saving } }
    #expect(model.state.shots[1].tonedStatus == .saved)
    #expect(model.state.shots[0].tonedStatus == .failed("保存できませんでした"))
    #expect(library.photos.count == 1)
    #expect(library.photos.first != photo)
    #expect(model.state.shots[1].photo == photo)
  }

  @Test("タイマーは数え終わると1枚撮り、途中で止めると撮らない")
  func countdown() async throws {
    let camera = FakeCamera()
    let state = CameraState(phase: .ready, preset: .cafe)
    let model = CameraModel(
      state: state, camera: camera, savePhoto: { _ in }, second: .milliseconds(10))
    model.send(.timerToggled)
    model.send(.shutterTapped)
    await until { model.state.shots.count == 1 }
    #expect(camera.log.captures == 1)

    model.send(.shutterTapped)
    model.send(.shutterTapped)
    try await Task.sleep(for: .milliseconds(200))
    #expect(model.state.phase == .ready)
    #expect(camera.log.captures == 1)
  }

  @Test("写真を見ているあいだは、背景の映像を止める")
  func pausesBackdrops() async {
    let camera = FakeCamera()
    let shot = Shot(id: 0, photo: camera.photo, preset: .cCurve, zoom: 2, status: .saved)
    let model = CameraModel(
      state: CameraState(phase: .ready, shots: [shot]), camera: camera, savePhoto: { _ in })
    model.send(.lastShotTapped)
    model.send(.toneToggled(0))
    model.send(.viewerClosed)
    #expect(camera.log.backdrops == [false, true])
  }

  /// 裏の処理が終わって条件を満たすまで待つ。満たさなければ、全体の制限時間で失敗する。
  private func until(_ condition: () -> Bool) async {
    while !condition(), !Task.isCancelled { try? await Task.sleep(for: .milliseconds(5)) }
  }
}

/// 呼ばれ方を記録するカメラ。
@MainActor
private final class FakeCamera: CameraClient {
  @MainActor final class Log {
    var startError: CameraError?
    var captureFails = false
    var starts = 0
    var captures = 0
    var backdrops: [Bool] = []
    nonisolated(unsafe) var observers = 0
  }

  nonisolated let log: Log
  nonisolated let photo = BundledPhotos.data("center-salad")!

  init() { log = Log() }

  func start(side: CameraSide, zoom: Double) async throws(CameraError) {
    log.starts += 1
    if let error = log.startError { throw error }
  }
  func capture() async throws -> Data {
    log.captures += 1
    if log.captureFails { throw CameraError.unavailable("失敗") }
    return photo
  }
  nonisolated func setBackdropsEnabled(_ isEnabled: Bool) {
    MainActor.assumeIsolated { log.backdrops.append(isEnabled) }
  }
  nonisolated var sceneChanges: AsyncStream<Void> {
    log.observers += 1
    return AsyncStream { $0.finish() }
  }
  nonisolated var backdrops: AsyncStream<Backdrop> { AsyncStream { $0.finish() } }
  nonisolated func use(_ side: CameraSide) {}
  nonisolated func setZoom(display: Double, smoothly: Bool) {}
  nonisolated func setExposure(_ value: Double) {}
  nonisolated func setFocus(_ focus: Focus) {}
  nonisolated func blink() {}
  func makePreview() -> AnyView { AnyView(EmptyView()) }
}

/// 保存された写真を覚えておく、写真アプリの代わり。
@MainActor
private final class FakeLibrary {
  var error: PhotoLibraryError?
  var photos: [Data] = []

  @Sendable func save(_ photo: Data) async throws {
    if let error { throw error }
    photos.append(photo)
  }
}
