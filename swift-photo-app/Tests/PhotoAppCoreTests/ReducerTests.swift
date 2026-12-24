import Foundation
import Testing

@testable import PhotoAppCore

@Suite("状態遷移")
struct ReducerTests {
  private let photo = Data([1, 2, 3])
  private var shot: Shot { Shot(photo: photo, preset: .cCurve) }

  /// イベントを順に流し、最後の状態とすべての副作用を返す。
  private func run(
    _ events: [CameraEvent], from initial: CameraState = CameraState()
  ) -> (state: CameraState, effects: [CameraEffect]) {
    events.reduce((initial, [])) { result, event in
      let step = reduce(result.0, event)
      return (step.state, result.1 + step.effects)
    }
  }

  @Test("起動から撮影・保存までの一連の流れ")
  func happyPath() {
    let result = run([
      .appeared, .cameraStarted, .shutterTapped, .captured(photo), .saveTapped, .saved,
    ])
    #expect(result.state.phase == .reviewing(shot, .saved))
    #expect(result.state.lastSaved == shot)
    #expect(result.effects == [.startCamera, .setZoom(2), .capture, .save(photo)])
  }

  @Test("撮影中にシャッターを連打しても1枚しか撮らない")
  func ignoresRepeatedShutter() {
    let result = run(
      [.shutterTapped, .shutterTapped, .shutterTapped], from: CameraState(phase: .ready))
    #expect(result.effects == [.capture])
  }

  @Test("明るさは範囲内に収まり、構図を変えても次の写真でも引き継ぐ")
  func exposurePersists() {
    let result = run(
      [
        .exposureChanged(9), .slid(.next), .shutterTapped, .captured(photo), .reviewClosed,
      ], from: CameraState(phase: .ready))
    #expect(result.state.exposure == 2)
    #expect(result.effects == [.setExposure(2), .setZoom(2), .capture])
  }

  @Test("明るさが変わらないときや撮影中は、カメラを操作しない")
  func exposureIgnored() {
    #expect(run([.exposureChanged(0.05)], from: CameraState(phase: .ready)).effects.isEmpty)
    #expect(run([.exposureChanged(1)], from: CameraState(phase: .capturing)).effects.isEmpty)
  }

  @Test("権限がなければ撮影できない")
  func deniedCannotCapture() {
    let result = run([.appeared, .cameraDenied, .shutterTapped])
    #expect(result.state.phase == .denied)
    #expect(result.effects == [.startCamera])
  }

  @Test("構図を切り替えると倍率も変わる")
  func presetChangesZoom() {
    let result = run([.presetSelected(.thirds)], from: CameraState(phase: .ready))
    #expect(result.state.preset == .thirds)
    #expect(result.effects == [.setZoom(1)])
  }

  @Test("起動中に選んだ構図の倍率は、カメラの準備ができてから反映する")
  func presetWhileStarting() {
    let result = run([.appeared, .presetSelected(.thirds), .cameraStarted])
    #expect(result.effects == [.startCamera, .setZoom(1)])
  }

  @Test("横スライドは順番に進み、端で止まる")
  func slideStopsAtEdges() {
    let ready = CameraState(phase: .ready, preset: .thirds)
    #expect(run([.slid(.next)], from: ready).state.preset == .cCurve)
    #expect(run([.slid(.previous)], from: ready).state.preset == .thirds)
    #expect(run(Array(repeating: .slid(.next), count: 9), from: ready).state.preset == .centered)
  }

  @Test("撮影中は構図を切り替えられない")
  func presetLockedWhileCapturing() {
    let result = run(
      [.slid(.next), .presetSelected(.thirds)], from: CameraState(phase: .capturing))
    #expect(result.state.preset == .cCurve)
    #expect(result.effects.isEmpty)
  }

  @Test("撮影に失敗したら、理由を出して撮影できる状態に戻る")
  func captureFailure() {
    let result = run([.shutterTapped, .captureFailed("失敗")], from: CameraState(phase: .ready))
    #expect(result.state.phase == .ready)
    #expect(result.state.notice == "失敗")
  }

  @Test("保存中は閉じられず、失敗したらやり直せる")
  func saveFailureAndRetry() {
    let reviewing = CameraState(phase: .reviewing(shot, .unsaved))
    #expect(
      run([.saveTapped, .reviewClosed], from: reviewing).state.phase == .reviewing(shot, .saving))

    let retried = run([.saveTapped, .saveFailed("失敗"), .saveTapped], from: reviewing)
    #expect(retried.effects == [.save(photo), .save(photo)])
    #expect(retried.state.lastSaved == nil)
  }

  @Test("保存済みの写真を開き直しても、二重に保存しない")
  func reopeningDoesNotSaveAgain() {
    let result = run(
      [.lastSavedTapped, .saveTapped], from: CameraState(phase: .ready, lastSaved: shot))
    #expect(result.state.phase == .reviewing(shot, .saved))
    #expect(result.effects.isEmpty)
  }
}
