import Foundation
import Testing

@testable import PhotoAppCore

@Suite("状態遷移")
struct ReducerTests {
  private let photo = Data([1, 2, 3])
  private var shot: Shot {
    Shot(id: 0, photo: photo, preset: .cCurve, zoom: CompositionPreset.cCurve.zoom)
  }

  /// 構図を選んだときに送られる、ズームと自動ピントの設定。
  private func aim(_ preset: CompositionPreset) -> [CameraEffect] {
    [.setZoom(preset.zoom), .setFocus(Focus(point: preset.guide.subject, isChosen: false))]
  }

  /// 起動直後の設定。カメラを合わせ直し、ゆっくり寄らずに、すぐ倍率に合わせる。
  private func launchAim(_ preset: CompositionPreset) -> [CameraEffect] {
    [
      .useCamera(preset.side),
      .setZoom(preset.zoom, smoothly: false),
      .setFocus(Focus(point: preset.guide.subject, isChosen: false)),
    ]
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

  @Test("どのモードの写真も、見ているあいだに整えられる。保存はし直さない")
  func tone() {
    let landscape = Shot(id: 1, photo: photo, preset: .preset(.horizon), zoom: 1)
    let viewing = CameraState(phase: .viewing, shots: [landscape, shot])
    let toned = run([.toneToggled(0), .toneToggled(1)], from: viewing)
    #expect(toned.state.shots.map(\.tone) == [.landscape, .food])
    #expect(toned.effects.isEmpty)
    #expect(
      run([.toneToggled(0), .toneToggled(1)], from: toned.state).state.shots == viewing.shots)
    let ready = CameraState(phase: .ready, shots: [shot])
    #expect(run([.toneToggled(0)], from: ready).state == ready)
  }

  @Test("整えた写真は、別の1枚として1回だけ保存する。失敗したらやり直せる")
  func saveToned() {
    let viewing = CameraState(phase: .viewing, shots: [saved(shot)])
    #expect(run([.tonedSaveTapped(0)], from: viewing).effects.isEmpty)

    let tapped = run([.toneToggled(0), .tonedSaveTapped(0), .tonedSaveTapped(0)], from: viewing)
    #expect(tapped.effects == [.saveToned(0, photo, .food)])

    let failed = run([.tonedSaveFailed(0, "失敗")], from: tapped.state)
    #expect(failed.state.shots[0].tonedStatus == .failed("失敗"))
    #expect(failed.state.shots[0].status == .saved)
    #expect(failed.state.notice == "失敗")

    // 見る画面を閉じたあとに終わっても、結果を残す。
    let done = run([.tonedSaveTapped(0), .viewerClosed, .tonedSaved(0)], from: failed.state)
    #expect(done.effects == [.saveToned(0, photo, .food)])
    #expect(done.state.shots[0].tonedStatus == .saved)
    #expect(done.state.notice == nil)
    #expect(run([.lastShotTapped, .tonedSaveTapped(0)], from: done.state).effects.isEmpty)
  }

  @Test("起動から撮影・保存までの一連の流れ")
  func happyPath() {
    let result = run([
      .appeared, .cameraStarted, .shutterTapped, .captured(photo), .saved(0),
    ])
    #expect(result.state.phase == .ready)
    #expect(result.state.shots == [saved(shot)])
    #expect(result.effects == [.startCamera] + launchAim(.cCurve) + [.capture, .save(0, photo)])
  }

  private func saved(_ shot: Shot) -> Shot {
    var shot = shot
    shot.status = .saved
    return shot
  }

  @Test("撮った直後に保存を始め、保存を待たずに次を撮れる")
  func readyRightAfterCapture() {
    let captured = run([.shutterTapped, .captured(photo)], from: CameraState(phase: .ready))
    #expect(captured.state.phase == .ready)
    #expect(captured.state.shots == [shot])
    #expect(captured.effects == [.capture, .save(0, photo)])

    let next = run([.shutterTapped], from: captured.state)
    #expect(next.state.phase == .capturing)
    #expect(next.effects == [.capture])
  }

  @Test("古い写真の保存結果は、次の写真を撮っているあいだでもその写真に反映する")
  func saveResultForOlderShot() {
    let other = Data([9])
    let result = run(
      [.shutterTapped, .captured(photo), .shutterTapped, .captured(other), .shutterTapped],
      from: CameraState(phase: .ready))
    #expect(result.state.phase == .capturing)
    #expect(result.state.shots.map(\.id) == [1, 0])

    let done = run([.saved(0)], from: result.state)
    #expect(done.state.phase == .capturing)
    #expect(done.state.shots.map(\.status) == [.saving, .saved])

    let failed = run([.saveFailed(1, "失敗")], from: done.state)
    #expect(failed.state.phase == .capturing)
    #expect(failed.state.shots.map(\.status) == [.failed("失敗"), .saved])
    #expect(failed.state.notice == "失敗")
  }

  @Test("保存に失敗した写真だけ、やり直せる")
  func saveFailureAndRetry() {
    let state = run(
      [.shutterTapped, .captured(photo), .saveFailed(0, "失敗")], from: CameraState(phase: .ready))
    #expect(state.state.shots[0].status == .failed("失敗"))
    #expect(state.state.notice == "失敗")

    let retried = run([.saveRetried(0)], from: state.state)
    #expect(retried.state.shots[0].status == .saving)
    #expect(retried.state.notice == nil)
    #expect(retried.effects == [.save(0, photo)])

    // 保存中や保存済みの写真、ない写真は何もしない。
    for event in [CameraEvent.saveRetried(0), .saveRetried(5)] {
      let again = run([event], from: retried.state)
      #expect(again.state == retried.state)
      #expect(again.effects.isEmpty)
    }
    let done = run([.saved(0), .saveRetried(0)], from: retried.state)
    #expect(done.state.shots == [saved(shot)])
    #expect(done.effects.isEmpty)
  }

  @Test("写真は20枚まで覚え、保存が済んでいない写真は消さない")
  func shotsAreCapped() {
    var state = CameraState(phase: .ready)
    for id in 0..<CameraState.maxShots + 5 {
      state = run([.shutterTapped, .captured(photo)], from: state).state
      // 1枚目だけ保存が終わらず、あとは保存できる。
      if id > 0 { state = run([.saved(id)], from: state).state }
    }
    #expect(state.shots.count == CameraState.maxShots)
    #expect(state.shots.first?.id == CameraState.maxShots + 4)
    #expect(state.shots.last == shot)
    #expect(state.shots.last?.status == .saving)

    // 保存中の写真が上限を超えて残っても、新しい写真は入る。
    var busy = CameraState(phase: .ready)
    for _ in 0..<CameraState.maxShots + 2 {
      busy = run([.shutterTapped, .captured(photo)], from: busy).state
    }
    #expect(busy.shots.count == CameraState.maxShots + 2)
  }

  @Test("写真を見る画面は、写真があるときだけ開き、保存中でも閉じられる")
  func viewerOpenAndClose() {
    #expect(run([.lastShotTapped], from: CameraState(phase: .ready)).state.phase == .ready)

    let opened = run(
      [.shutterTapped, .captured(photo), .lastShotTapped], from: CameraState(phase: .ready))
    #expect(opened.state.phase == .viewing)
    #expect(opened.state.shots[0].status == .saving)
    #expect(opened.effects == [.capture, .save(0, photo)])

    let saved = run([.saved(0)], from: opened.state)
    #expect(saved.state.phase == .viewing)
    #expect(saved.state.shots == [self.saved(shot)])

    let closed = run([.viewerClosed], from: opened.state)
    #expect(closed.state.phase == .ready)
    #expect(run([.viewerClosed], from: closed.state).state == closed.state)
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
        .exposureChanged(9), .slid(.next), .shutterTapped, .captured(photo),
      ], from: CameraState(phase: .ready))
    #expect(result.state.exposure == 2)
    #expect(result.effects == [.setExposure(2)] + aim(.triangle) + [.capture, .save(0, photo)])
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

  @Test("カメラを始められなかったら、アプリに戻ったときにやり直す")
  func restartsWhenActive() {
    let failed = run([.appeared, .cameraUnavailable("失敗")])
    #expect(failed.state.phase == .unavailable("失敗"))
    let retried = run([.becameActive, .becameActive, .cameraStarted], from: failed.state)
    #expect(retried.state.phase == .ready)
    #expect(retried.effects == [.startCamera] + launchAim(.cCurve))
    // 動いているときや、許可がないときは何もしない。
    for phase in [CameraState.Phase.ready, .starting, .capturing, .viewing, .denied] {
      let state = CameraState(phase: phase)
      #expect(run([.becameActive], from: state).state == state)
      #expect(run([.becameActive], from: state).effects.isEmpty)
    }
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
      [.zoomChanged(2.4), .shutterTapped, .captured(photo)],
      from: CameraState(phase: .ready))
    #expect(zoomed.state.zoom == 2.4)
    #expect(zoomed.effects == [.setZoom(2.4, smoothly: false), .capture, .save(0, photo)])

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
    #expect(Zoom.activeStop(for: 1.5, side: .back) == 1)
    #expect(Zoom.activeStop(for: 0.7, side: .back) == 0.5)
    #expect(Zoom.activeStop(for: 1.98, side: .back) == 2)
    #expect(Zoom.label(1.98) == "2×")
    #expect(Zoom.label(1.5) == "1.5×")

    let result = run([.zoomSelected(1), .zoomSelected(5)], from: CameraState(phase: .ready))
    #expect(result.effects == [.setZoom(1), .setZoom(5)])
  }

  @Test("おすすめの倍率は、画質が落ちにくいボタンの倍率にそろえる")
  func recommendedZoomIsAStop() {
    for preset in CompositionPreset.all {
      #expect(Zoom.stops(for: preset.side).contains(preset.zoom), "\(preset.name)")
    }
  }

  @Test("自撮りを選ぶと前面カメラになり、ほかの構図にすると背面に戻る")
  func selfieSwitchesCamera() {
    let selfie = CompositionPreset.selfie
    let focus = CameraEffect.setFocus(Focus(point: selfie.guide.subject, isChosen: false))
    let front = run(
      [.exposureChanged(1), .presetSelected(.selfie)], from: CameraState(phase: .ready))
    #expect(
      front.effects == [
        .setExposure(1), .useCamera(.front), .setZoom(1, smoothly: false), .setExposure(1), focus,
      ])

    let back = run([.modeSelected(.food)], from: front.state)
    #expect(back.effects.first == .useCamera(.back))
    #expect(run([.slid(.next)], from: back.state).effects == aim(.triangle))
  }

  @Test("起動中に自撮りを選んでも、準備ができたら前面カメラになる")
  func selfieWhileStarting() {
    let result = run([.appeared, .presetSelected(.selfie), .cameraStarted])
    #expect(result.effects.prefix(2) == [.startCamera, .useCamera(.front)])
  }

  @Test("自撮りの倍率は、前面カメラの範囲に収まる")
  func selfieZoomLimits() {
    let ready = CameraState(phase: .ready, preset: .selfie)
    #expect(run([.zoomChanged(5)], from: ready).state.zoom == 2)
    #expect(run([.zoomChanged(0.5)], from: ready).state.zoom == 1)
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
    #expect(result.effects == [.startCamera] + launchAim(.thirds))
  }

  @Test("起動の知らせが重なっても、カメラは1度しか起こさない")
  func appearedTwice() {
    let result = run([.appeared, .appeared, .cameraStarted, .appeared])
    #expect(result.effects == [.startCamera] + launchAim(.cCurve))
    #expect(result.state.phase == .ready)
  }

  @Test("起動後に構図を変えたときの倍率は、ゆっくり寄る")
  func zoomSmoothAfterLaunch() {
    let result = run([.slid(.next)], from: CameraState(phase: .ready))
    #expect(result.effects == aim(.triangle))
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
    let viewing = CameraState(phase: .viewing, shots: [shot])
    #expect(run([.modeSelected(.landscape)], from: viewing).state == viewing)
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

  @Test("点線を隠していても、構図が変わるか選び直すと出し直す")
  func outlineReturns() {
    var hidden = CameraState(phase: .ready)
    hidden = run([.outlineToggled], from: hidden).state
    #expect(!hidden.showsOutline)

    #expect(run([.slid(.next)], from: hidden).state.showsOutline)
    #expect(run([.modeSelected(.landscape)], from: hidden).state.showsOutline)
    #expect(run([.presetSelected(.thirds)], from: hidden).state.showsOutline)
    let again = run([.presetSelected(.cCurve)], from: hidden)
    #expect(again.state.showsOutline)
    #expect(again.state.preset == .cCurve)

    let starting = CameraState(phase: .starting)
    #expect(run([.outlineToggled, .slid(.next)], from: starting).state.showsOutline)
  }

  @Test("点線は、写真を撮っても倍率を変えても戻らない")
  func outlineStaysHidden() {
    var state = CameraState(phase: .ready)
    state = run([.outlineToggled], from: state).state
    state =
      run([.shutterTapped, .captured(photo), .zoomSelected(1), .zoomChanged(3)], from: state)
      .state
    #expect(!state.showsOutline)
    #expect(run([.outlineToggled], from: state).state.showsOutline)
  }

  @Test("撮影中は、構図を選び直しても点線は戻らない")
  func outlineLockedWhileCapturing() {
    var capturing = CameraState(phase: .capturing)
    capturing.showsOutline = false
    #expect(run([.presetSelected(.cCurve), .slid(.next)], from: capturing).state == capturing)
  }

  @Test("撮影中は点線の切り替えを受け付けない")
  func outlineIgnoredWhileCapturing() {
    let capturing = CameraState(phase: .capturing)
    let result = run([.outlineToggled], from: capturing)
    #expect(result.state == capturing)
    #expect(result.effects.isEmpty)
  }

  // MARK: セルフタイマー

  private var timerReady: CameraState {
    var state = CameraState(phase: .ready, preset: .selfie)
    state.usesTimer = true
    return state
  }

  private var ticks: [CameraEvent] {
    Array(repeating: .countdownTicked, count: CameraState.timerSeconds)
  }

  @Test("タイマーは人物モードの待機中だけ切り替えられる")
  func timerToggleOnlyInPerson() {
    #expect(run([.timerToggled], from: CameraState(phase: .ready)).state.usesTimer == false)
    let person = CameraState(phase: .ready, preset: .selfie)
    #expect(run([.timerToggled], from: person).state.usesTimer)
    #expect(run([.timerToggled, .timerToggled], from: person).state.usesTimer == false)
    #expect(
      run([.timerToggled], from: CameraState(phase: .capturing, preset: .selfie)).state.usesTimer
        == false)
  }

  @Test("人物モードを出るとタイマーが切れ、人物の中や次の写真では残る")
  func timerResetsOutsidePerson() {
    let within = run([.slid(.previous), .presetSelected(.cafe)], from: timerReady).state
    #expect(within.usesTimer)
    #expect(run([.modeSelected(.food)], from: timerReady).state.usesTimer == false)
    #expect(run([.modeSelected(.landscape)], from: timerReady).state.usesTimer == false)
    let again = run(
      [.shutterTapped] + ticks + [.captured(photo)], from: timerReady
    ).state
    #expect(again.usesTimer)
  }

  @Test("タイマーを使うと10秒数えてから撮る")
  func countdownToCapture() {
    var state = CameraState(phase: .ready, preset: .selfie)
    state.usesTimer = true
    let start = run([.shutterTapped], from: state)
    #expect(start.state.phase == .counting(10))
    #expect(start.effects == [.startCountdown])

    let result = run([.shutterTapped] + ticks, from: state)
    #expect(result.state.phase == .capturing)
    #expect(result.effects.suffix(2) == [.stopCountdown, .capture])
    #expect(result.effects.filter { $0 == .startCountdown }.count == 1)
  }

  @Test("タイマーを使わないときは、すぐに撮る")
  func noTimerCapturesAtOnce() {
    let result = run([.shutterTapped], from: CameraState(phase: .ready, preset: .selfie))
    #expect(result.effects == [.capture])
  }

  @Test("数えている途中でシャッターを押すと取り消す")
  func shutterCancelsCountdown() {
    let result = run([.shutterTapped, .countdownTicked, .shutterTapped], from: timerReady)
    #expect(result.state.phase == .ready)
    #expect(result.effects.suffix(1) == [.stopCountdown])
  }

  @Test("取り消したあとに届いた1秒は無視する")
  func staleTickIgnored() {
    let cancelled = run([.shutterTapped, .shutterTapped], from: timerReady)
    let result = run(ticks, from: cancelled.state)
    #expect(result.state == cancelled.state)
    #expect(result.effects.isEmpty)
  }

  @Test("アプリが前面を離れたら取り消す。数えていないときは何もしない")
  func becameInactive() {
    let result = run([.shutterTapped, .becameInactive], from: timerReady)
    #expect(result.state.phase == .ready)
    #expect(result.effects.suffix(1) == [.stopCountdown])
    for phase in [CameraState.Phase.ready, .capturing, .viewing] {
      let state = CameraState(phase: phase)
      let step = reduce(state, .becameInactive)
      #expect(step.state == state)
      #expect(step.effects.isEmpty)
    }
  }

  @Test("数えているあいだも、場所が変わればピントを自動に戻す")
  func sceneChangedWhileCounting() {
    var state = timerReady
    state.chosenFocus = CGPoint(x: 0.2, y: 0.3)
    let result = run([.shutterTapped, .sceneChanged], from: state)
    #expect(result.state.chosenFocus == nil)
    #expect(result.state.phase == .counting(10))
    #expect(
      result.effects.last == .setFocus(Focus(point: Guide.selfie.subject, isChosen: false)))
  }

  @Test("数えているあいだは、ほかの操作を受け付けない")
  func lockedWhileCounting() {
    let counting = run([.shutterTapped], from: timerReady).state
    let events: [CameraEvent] = [
      .presetSelected(.cafe), .slid(.next), .modeSelected(.food), .outlineToggled, .timerToggled,
      .zoomChanged(2), .zoomSelected(2), .exposureChanged(1), .focusTapped(CGPoint(x: 0.1, y: 0.1)),
      .lastShotTapped, .viewerClosed,
    ]
    for event in events {
      let step = reduce(counting, event)
      #expect(step.state == counting, "\(event)")
      #expect(step.effects.isEmpty, "\(event)")
    }
  }

  @Test("ライトは背面カメラのとき、残り3秒以上のあいだだけ点滅する")
  func blinkOnlyForBackCamera() {
    var back = CameraState(phase: .ready, preset: .cafe)
    back.usesTimer = true
    var state = reduce(back, .shutterTapped)
    var blinks = [state.effects.contains(.blink)]
    for _ in 1..<CameraState.timerSeconds {
      state = reduce(state.state, .countdownTicked)
      blinks.append(state.effects.contains(.blink))
    }
    // 10秒から1秒まで。3秒以上のときだけ点滅する。
    #expect(blinks == [true, true, true, true, true, true, true, true, false, false])
    #expect(reduce(state.state, .countdownTicked).effects == [.stopCountdown, .capture])

    let front = run([.shutterTapped] + ticks, from: timerReady)
    #expect(!front.effects.contains(.blink))
  }

  @Test("新しい2つの自撮りは前面カメラで、倍率1で始まる")
  func newSelfiePresets() {
    for preset in [CompositionPreset.groupSelfie, .viewSelfie] {
      #expect(preset.side == .front && preset.zoom == 1 && preset.mode == .person)
      #expect(ShootingMode.person.presets.contains(preset))
    }
    #expect(Guide.viewSelfie.subject == CGPoint(x: 0.3, y: 0.42))
  }

  // MARK: 設定

  private var reordered: Preferences {
    var preferences = Preferences()
    preferences.setOrder([.thirds, .cCurve, .triangle], for: .food)
    return preferences
  }

  @Test("設定の並びは、足りない構図を標準の順で後ろに足し、知らない・重複・別モードの id は無視する")
  func preferencesMerge() throws {
    let json = """
      {"startMode":"person","order":["selfie","bogus","thirds","thirds","cCurve","horizon"]}
      """
    let preferences = try JSONDecoder().decode(Preferences.self, from: Data(json.utf8))
    #expect(preferences.startMode == .person)
    #expect(
      preferences.presets(for: .food).map(\.id) == [
        .thirds, .cCurve, .triangle, .centered, .drink, .long, .closeup,
      ])
    #expect(preferences.presets(for: .person).first?.id == .selfie)
    #expect(preferences.presets(for: .person).count == ShootingMode.person.presets.count)
    #expect(preferences.presets(for: .landscape).map(\.id).first == .horizon)
    #expect(Preferences().presets(for: .person) == ShootingMode.person.presets)
    #expect(Preferences().hasDefaultOrder)
    #expect(!preferences.hasDefaultOrder)
  }

  @Test("設定は保存して読み戻せ、壊れたデータや空のデータは標準になる")
  func preferencesCodable() throws {
    var preferences = reordered
    preferences.startMode = .landscape
    #expect(Preferences.decoded(from: preferences.encoded) == preferences)
    #expect(Preferences.decoded(from: Data("garbage".utf8)) == Preferences())
    #expect(Preferences.decoded(from: Data(#"{"startMode":"nothing"}"#.utf8)) == Preferences())
    #expect(
      Preferences.decoded(from: Data("{}".utf8)).presets(for: .food) == ShootingMode.food.presets)
    #expect(Preferences.decoded(from: nil) == Preferences())

    preferences.resetOrder()
    #expect(preferences.hasDefaultOrder)
    #expect(preferences.startMode == .landscape)
  }

  @Test("最初の構図は、設定の起動モードの先頭になる。構図を渡せばそちらを使う")
  func startPresetFromPreferences() {
    var preferences = reordered
    #expect(CameraState(preferences: preferences).preset == .thirds)
    preferences.startMode = .person
    #expect(CameraState(preferences: preferences).preset == .cafe)
    #expect(CameraState(preset: .road, preferences: preferences).preset == .road)
  }

  @Test("横スライドとモード選択は、並べ替えた順に従う")
  func slideFollowsOrder() {
    var preferences = reordered
    preferences.setOrder([.selfie, .cafe], for: .person)
    let ready = CameraState(phase: .ready, preferences: preferences)
    #expect(ready.preset == .thirds)
    #expect(run([.slid(.previous)], from: ready).state.preset == .thirds)
    let slid = run([.slid(.next), .slid(.next), .slid(.next)], from: ready).state
    #expect(slid.preset == .centered)

    let person = run([.modeSelected(.person)], from: ready)
    #expect(person.state.preset == .selfie)
    #expect(person.effects.first == .useCamera(.front))
    #expect(run([.slid(.next)], from: person.state).state.preset == .cafe)
    #expect(run([.modeSelected(.food)], from: person.state).state.preset == .thirds)
  }

  @Test("前面カメラの構図が先頭なら、起動のときに最初からそのカメラにする")
  func frontPresetAtLaunch() {
    var preferences = Preferences()
    preferences.startMode = .person
    preferences.setOrder([.selfie, .cafe], for: .person)
    let result = run([.appeared, .cameraStarted], from: CameraState(preferences: preferences))
    #expect(result.state.preset == .selfie)
    #expect(result.effects == [.startCamera] + launchAim(.selfie))
  }

  @Test("起動中に構図を変えても、準備ができたらそのカメラにそろえる")
  func presetChangeWhileStarting() {
    let back = run([.appeared, .slid(.next), .cameraStarted])
    #expect(back.effects == [.startCamera] + launchAim(.triangle))

    var preferences = Preferences()
    preferences.startMode = .person
    preferences.setOrder([.selfie, .cafe], for: .person)
    let toBack = run(
      [.appeared, .slid(.next), .cameraStarted], from: CameraState(preferences: preferences))
    #expect(toBack.effects == [.startCamera] + launchAim(.cafe))
    #expect(toBack.effects.contains(.useCamera(.back)))
  }

  @Test("起動のときの明るさは、0 でなければ渡す")
  func launchExposure() {
    var state = CameraState(phase: .starting)
    state.exposure = 1
    let effects = reduce(state, .cameraStarted).effects
    #expect(effects.contains(.setExposure(1)))
    #expect(!run([.appeared, .cameraStarted]).effects.contains(.setExposure(0)))
  }

  @Test("設定を変えたら、1度だけ保存する。今の構図は変えず、どの状態でも受け付ける")
  func preferencesChanged() {
    for phase in [CameraState.Phase.starting, .ready, .capturing, .counting(5), .viewing] {
      let state = CameraState(phase: phase, preset: .triangle)
      let result = run(
        [.preferencesChanged(reordered), .preferencesChanged(reordered)], from: state)
      #expect(result.state.preferences == reordered)
      #expect(result.state.preset == .triangle)
      #expect(result.state.zoom == state.zoom)
      #expect(result.effects == [.savePreferences(reordered)])
    }
  }

  @Test("設定が変わらなければ、保存しない")
  func preferencesUnchanged() {
    let state = CameraState(phase: .ready)
    let result = run([.preferencesChanged(Preferences())], from: state)
    #expect(result.state == state)
    #expect(result.effects.isEmpty)
  }
}
