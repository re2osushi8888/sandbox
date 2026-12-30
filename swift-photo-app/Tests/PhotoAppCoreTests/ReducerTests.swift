import Foundation
import Testing

@testable import PhotoAppCore

@Suite("状態遷移")
struct ReducerTests {
  private let photo = Data([1, 2, 3])
  private var shot: Shot {
    Shot(photo: photo, preset: .cCurve, zoom: CompositionPreset.cCurve.zoom)
  }

  /// 構図を選んだときに送られる、ズームと自動ピントの設定。
  private func aim(_ preset: CompositionPreset) -> [CameraEffect] {
    [.setZoom(preset.zoom), .setFocus(Focus(point: preset.guide.subject, isChosen: false))]
  }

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
    #expect(result.effects == [.startCamera] + aim(.cCurve) + [.capture, .save(photo)])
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
    #expect(result.effects == [.setExposure(2)] + aim(.triangle) + [.capture])
  }

  @Test("明るさが変わらないときや撮影中は、カメラを操作しない")
  func exposureIgnored() {
    #expect(run([.exposureChanged(0.05)], from: CameraState(phase: .ready)).effects.isEmpty)
    #expect(run([.exposureChanged(1)], from: CameraState(phase: .capturing)).effects.isEmpty)
  }

  @Test("タップした位置にピントを合わせ、写す場所が変わったら自動に戻す")
  func focusReturnsToAuto() {
    let point = CGPoint(x: 0.2, y: 0.3)
    let tapped = run([.focusTapped(point)], from: CameraState(phase: .ready))
    #expect(tapped.state.chosenFocus == point)
    #expect(tapped.effects == [.setFocus(Focus(point: point, isChosen: true))])

    let moved = run([.sceneChanged, .sceneChanged], from: tapped.state)
    #expect(moved.state.chosenFocus == nil)
    #expect(moved.effects == [aim(.cCurve)[1]])
  }

  @Test("構図を変えたら、タップで選んだピントは解除する")
  func presetClearsFocus() {
    let result = run(
      [.focusTapped(CGPoint(x: 0.2, y: 0.3)), .slid(.next)], from: CameraState(phase: .ready))
    #expect(result.state.chosenFocus == nil)
    #expect(result.effects.suffix(2) == aim(.triangle)[...])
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
    #expect(result.effects == aim(.thirds))
  }

  @Test("変えた倍率は次の写真でも残り、構図を変えると推奨に戻る")
  func zoomResetsWithPreset() {
    let zoomed = run(
      [.zoomChanged(2.4), .shutterTapped, .captured(photo), .reviewClosed],
      from: CameraState(phase: .ready))
    #expect(zoomed.state.zoom == 2.4)
    #expect(zoomed.effects == [.setZoom(2.4, smoothly: false), .capture])

    let moved = run([.slid(.next)], from: zoomed.state)
    #expect(moved.state.zoom == CompositionPreset.triangle.zoom)
    #expect(moved.effects == aim(.triangle))
  }

  @Test("選択中の構図をもう一度選ぶと、推奨の倍率に戻る")
  func reselectingRestoresZoom() {
    let result = run([.zoomChanged(3), .presetSelected(.cCurve)], from: CameraState(phase: .ready))
    #expect(result.state.zoom == CompositionPreset.cCurve.zoom)
  }

  @Test("間の倍率はひとつ下のボタンに表示し、押すとそのボタンの倍率になる")
  func zoomButtons() {
    #expect(Zoom.activeStop(for: 1.5) == 1)
    #expect(Zoom.activeStop(for: 0.7) == 0.5)
    #expect(Zoom.activeStop(for: 1.98) == 2)
    #expect(Zoom.label(1.98) == "2×")
    #expect(Zoom.label(1.5) == "1.5×")

    let result = run([.zoomSelected(1), .zoomSelected(5)], from: CameraState(phase: .ready))
    #expect(result.effects == [.setZoom(1), .setZoom(5)])
  }

  @Test("おすすめの倍率は、画質が落ちにくいボタンの倍率にそろえる")
  func recommendedZoomIsAStop() {
    for preset in CompositionPreset.all {
      #expect(Zoom.stops.contains(preset.zoom), "\(preset.name)")
    }
  }

  @Test("倍率は範囲内に収まり、撮影中は変わらない")
  func zoomLimits() {
    #expect(run([.zoomChanged(40)], from: CameraState(phase: .ready)).state.zoom == 5)
    #expect(run([.zoomChanged(0.1)], from: CameraState(phase: .ready)).state.zoom == 0.5)
    #expect(run([.zoomChanged(3)], from: CameraState(phase: .capturing)).effects.isEmpty)
  }

  @Test("起動中に選んだ構図の倍率は、カメラの準備ができてから反映する")
  func presetWhileStarting() {
    let result = run([.appeared, .presetSelected(.thirds), .cameraStarted])
    #expect(result.effects == [.startCamera] + aim(.thirds))
  }

  @Test("横スライドは順番に進み、端で止まる")
  func slideStopsAtEdges() {
    let ready = CameraState(phase: .ready, preset: .cCurve)
    #expect(run([.slid(.next)], from: ready).state.preset == .triangle)
    #expect(run([.slid(.previous)], from: ready).state.preset == .cCurve)
    #expect(run(Array(repeating: .slid(.next), count: 9), from: ready).state.preset == .thirds)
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

  @Test("モードを選ぶと、そのモードの最初の構図になり、カメラも合わせる")
  func modeSelected() {
    let result = run([.modeSelected(.person)], from: CameraState(phase: .ready))
    #expect(result.state.preset == ShootingMode.person.presets[0])
    #expect(result.state.preset.mode == .person)
    #expect(result.state.zoom == result.state.preset.zoom)
    #expect(result.effects == aim(.cafe))
  }

  @Test("今のモードをもう一度選んでも、何も変わらない")
  func sameModeIgnored() {
    let state = run([.slid(.next)], from: CameraState(phase: .ready)).state
    let result = run([.modeSelected(.food)], from: state)
    #expect(result.state == state)
    #expect(result.effects.isEmpty)
  }

  @Test("撮影中と確認中はモードを変えない")
  func modeIgnoredWhileBusy() {
    let capturing = CameraState(phase: .capturing)
    #expect(run([.modeSelected(.landscape)], from: capturing).state == capturing)
    let reviewing = CameraState(phase: .reviewing(shot, .unsaved))
    #expect(run([.modeSelected(.landscape)], from: reviewing).state == reviewing)
  }

  @Test("横スライドは同じモードの中だけを動き、端で止まる")
  func slideStaysInMode() {
    let presets = ShootingMode.person.presets
    var state = run([.modeSelected(.person)], from: CameraState(phase: .ready)).state
    state = run(Array(repeating: .slid(.previous), count: 2), from: state).state
    #expect(state.preset == presets[0])
    state = run(Array(repeating: .slid(.next), count: presets.count + 3), from: state).state
    #expect(state.preset == presets[presets.count - 1])
    #expect(state.preset.mode == .person)
  }

  @Test("モードごとの構図は、そのモードに属し、idで探せる")
  func presetsBelongToMode() {
    for mode in ShootingMode.allCases {
      #expect(!mode.presets.isEmpty)
      for preset in mode.presets {
        #expect(preset.mode == mode)
        #expect(CompositionPreset.preset(preset.id) == preset)
      }
    }
    #expect(
      CompositionPreset.all.count == Set(CompositionPreset.all.map(\.id)).count)
    #expect(CompositionPreset.all.count == CompositionPreset.ID.allCases.count)
  }

  @Test("点線の表示は、構図・モード・写真が変わっても引き継ぐ")
  func outlinePersists() {
    var state = CameraState(phase: .ready)
    #expect(state.showsOutline)
    state = run([.outlineToggled], from: state).state
    #expect(!state.showsOutline)
    state =
      run(
        [
          .slid(.next), .modeSelected(.landscape), .presetSelected(.road), .shutterTapped,
          .captured(photo), .reviewClosed,
        ], from: state
      ).state
    #expect(!state.showsOutline)
    #expect(run([.outlineToggled], from: state).state.showsOutline)
  }

  @Test("撮影中は点線の切り替えを受け付けない")
  func outlineIgnoredWhileCapturing() {
    let capturing = CameraState(phase: .capturing)
    let result = run([.outlineToggled], from: capturing)
    #expect(result.state == capturing)
    #expect(result.effects.isEmpty)
  }
}
