import CoreGraphics
import Foundation

/// 撮影した1枚と、そのとき使った構図と倍率。
public struct Shot: Equatable, Sendable {
  public let photo: Data
  public let preset: CompositionPreset
  public let zoom: Double

  public init(photo: Data, preset: CompositionPreset, zoom: Double) {
    self.photo = photo
    self.preset = preset
    self.zoom = zoom
  }
}

public enum SaveStatus: Equatable, Sendable {
  case unsaved, saving, saved
  case failed(String)
}

public struct CameraState: Equatable, Sendable {
  /// セルフタイマーの秒数。選ばせない。
  public static let timerSeconds = 10

  public enum Phase: Equatable, Sendable {
    case idle, starting, denied, ready, capturing
    /// セルフタイマーの残り秒数。
    case counting(Int)
    case unavailable(String)
    case reviewing(Shot, SaveStatus)
  }

  public var phase: Phase
  public var preset: CompositionPreset
  /// 今の倍率。構図を変えると、その構図の推奨に戻る。
  public var zoom: Double
  /// 明るさの補正（EV）。構図を変えても、次の写真でも引き継ぐ。
  public var exposure = 0.0
  /// タップで選んだピントの位置。nil なら構図の主役の位置に自動で合わせる。
  public var chosenFocus: CGPoint?
  /// 最後に写真へ保存した1枚。左下のサムネイルに出す。
  public var lastSaved: Shot?
  /// 撮影に失敗したときなど、ヒントの代わりに出す一言。
  public var notice: String?
  /// 点線を出すか。グリッドは常に出す。構図・モード・写真が変わっても引き継ぐ。
  public var showsOutline = true
  /// セルフタイマーを使うか。人物モードだけで使い、モードを出たら切る。構図や写真が変わっても引き継ぐ。
  public var usesTimer = false

  public init(
    phase: Phase = .idle, preset: CompositionPreset = .cCurve, lastSaved: Shot? = nil,
    notice: String? = nil
  ) {
    self.phase = phase
    self.preset = preset
    self.zoom = preset.zoom
    self.lastSaved = lastSaved
    self.notice = notice
  }
}

/// ユーザーの操作と、カメラや保存処理からの結果。
public enum CameraEvent: Equatable, Sendable {
  case appeared
  case cameraStarted
  case cameraDenied
  case cameraUnavailable(String)
  case presetSelected(CompositionPreset.ID)
  /// そのモードの最初の構図を選ぶ。
  case modeSelected(ShootingMode)
  case outlineToggled
  case timerToggled
  case slid(SlideDirection)
  case zoomChanged(Double)
  case zoomSelected(Double)
  case exposureChanged(Double)
  case focusTapped(CGPoint)
  /// 写している場所が大きく変わった。
  case sceneChanged
  case shutterTapped
  /// セルフタイマーが1秒進んだ。
  case countdownTicked
  /// アプリが前面から離れた。
  case becameInactive
  case captured(Data)
  case captureFailed(String)
  case saveTapped
  case saved
  case saveFailed(String)
  case reviewClosed
  case lastSavedTapped
}

/// 状態遷移の外側で実行する副作用。
public enum CameraEffect: Equatable, Sendable {
  case startCamera
  case useCamera(CameraSide)
  /// 指の動きに追従させるときは `smoothly` を false にして、すぐに反映する。
  case setZoom(Double, smoothly: Bool = true)
  case setExposure(Double)
  case setFocus(Focus)
  case startCountdown
  case stopCountdown
  /// 背面カメラのとき、画面が見えない人に知らせるためにライトを一瞬つける。
  case blink
  case capture
  case save(Data)
}

/// 状態遷移の本体。副作用は実行せず、値として返すだけの純粋関数。
public func reduce(
  _ state: CameraState, _ event: CameraEvent
) -> (state: CameraState, effects: [CameraEffect]) {
  var next = state

  switch (state.phase, event) {
  case (.idle, .appeared):
    next.phase = .starting
    return (next, [.startCamera])

  case (.starting, .cameraStarted):
    next.phase = .ready
    return (next, aim(for: state, from: .back))

  case (.starting, .cameraDenied):
    next.phase = .denied

  case (.starting, .cameraUnavailable(let message)):
    next.phase = .unavailable(message)

  // 撮影中と確認中は、写っている内容と構図がずれないように切り替えを受け付けない。
  case (.capturing, .presetSelected), (.capturing, .slid), (.capturing, .modeSelected),
    (.counting, .presetSelected), (.counting, .slid), (.counting, .modeSelected),
    (.reviewing, .presetSelected), (.reviewing, .slid), (.reviewing, .modeSelected):
    break

  case (.capturing, .outlineToggled), (.counting, .outlineToggled):
    break

  case (_, .outlineToggled):
    next.showsOutline.toggle()

  case (_, .modeSelected(let mode)):
    guard mode != state.preset.mode, let first = mode.presets.first else { break }
    return select(first, in: state)

  // 選択中の構図をもう一度選んだら、推奨の倍率に戻す。
  case (.ready, .presetSelected(state.preset.id)):
    return zoom(to: state.preset.zoom, in: state)

  case (_, .presetSelected(let id)):
    return select(.preset(id), in: state)

  case (_, .slid(let direction)):
    return select(state.preset.neighbor(direction), in: state)

  case (.ready, .zoomChanged(let value)):
    return zoom(
      to: Zoom.normalized(value, recommended: state.preset.zoom, side: state.preset.side),
      in: state, smoothly: false)

  case (.ready, .zoomSelected(let value)):
    return zoom(to: value, in: state)

  case (.ready, .exposureChanged(let value)):
    next.exposure = Exposure.normalized(value)
    return (next, next.exposure == state.exposure ? [] : [.setExposure(next.exposure)])

  case (.ready, .focusTapped(let point)):
    next.chosenFocus = point
    return (next, [.setFocus(Focus(point: point, isChosen: true))])

  // 撮られる人がフレームに入ってくるので、数えているあいだも自動に戻す。
  case (.ready, .sceneChanged), (.counting, .sceneChanged):
    guard state.chosenFocus != nil else { break }
    next.chosenFocus = nil
    return (next, [.setFocus(Focus(point: state.preset.guide.subject, isChosen: false))])

  case (.ready, .timerToggled):
    guard state.preset.mode == .person else { break }
    next.usesTimer.toggle()

  case (.ready, .shutterTapped) where state.usesTimer:
    next.phase = .counting(CameraState.timerSeconds)
    next.notice = nil
    return (next, [.startCountdown] + blink(state, remaining: CameraState.timerSeconds))

  case (.counting(let remaining), .countdownTicked):
    guard remaining > 1 else {
      next.phase = .capturing
      return (next, [.stopCountdown, .capture])
    }
    next.phase = .counting(remaining - 1)
    return (next, blink(state, remaining: remaining - 1))

  case (.counting, .shutterTapped), (.counting, .becameInactive):
    next.phase = .ready
    return (next, [.stopCountdown])

  case (.ready, .shutterTapped):
    next.phase = .capturing
    next.notice = nil
    return (next, [.capture])

  case (.capturing, .captured(let photo)):
    next.phase = .reviewing(Shot(photo: photo, preset: state.preset, zoom: state.zoom), .unsaved)

  case (.capturing, .captureFailed(let message)):
    next.phase = .ready
    next.notice = message

  case (.reviewing(let shot, .unsaved), .saveTapped),
    (.reviewing(let shot, .failed), .saveTapped):
    next.phase = .reviewing(shot, .saving)
    return (next, [.save(shot.photo)])

  case (.reviewing(let shot, .saving), .saved):
    next.phase = .reviewing(shot, .saved)
    next.lastSaved = shot

  case (.reviewing(let shot, .saving), .saveFailed(let message)):
    next.phase = .reviewing(shot, .failed(message))

  // 保存の結果が次の写真に混ざらないように、保存が終わるまでは閉じない。
  case (.reviewing(_, .saving), .reviewClosed):
    break

  case (.reviewing, .reviewClosed):
    next.phase = .ready

  case (.ready, .lastSavedTapped):
    if let shot = state.lastSaved { next.phase = .reviewing(shot, .saved) }

  default:
    break
  }
  return (next, [])
}

private func select(
  _ preset: CompositionPreset, in state: CameraState
) -> (state: CameraState, effects: [CameraEffect]) {
  guard preset != state.preset else { return (state, []) }
  var next = state
  next.preset = preset
  next.zoom = preset.zoom
  next.notice = nil
  next.chosenFocus = nil
  // 料理の写真がタイマーで遅れないように、人物モードを出たら切る。
  if preset.mode != .person { next.usesTimer = false }
  return (next, state.phase == .ready ? aim(for: next, from: state.preset.side) : [])
}

/// 残り3秒以上のあいだだけ光らせる。最後の2秒は光らせず、露出が落ち着くのを待ち、光が止まったら撮る合図にする。
private func blink(_ state: CameraState, remaining: Int) -> [CameraEffect] {
  remaining >= 3 && state.preset.side == .back ? [.blink] : []
}

private func zoom(
  to value: Double, in state: CameraState, smoothly: Bool = true
) -> (state: CameraState, effects: [CameraEffect]) {
  guard value != state.zoom else { return (state, []) }
  var next = state
  next.zoom = value
  return (next, [.setZoom(value, smoothly: smoothly)])
}

/// 構図に合わせたカメラの設定。`from` は今つながっているカメラ。
private func aim(for state: CameraState, from side: CameraSide) -> [CameraEffect] {
  let focus = CameraEffect.setFocus(Focus(point: state.preset.guide.subject, isChosen: false))
  guard state.preset.side != side else { return [.setZoom(state.zoom), focus] }
  // 明るさはカメラごとの設定なので、切り替えたら渡し直す。
  return [
    .useCamera(state.preset.side), .setZoom(state.zoom, smoothly: false),
    .setExposure(state.exposure), focus,
  ]
}
