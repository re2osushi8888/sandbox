import CoreGraphics
import Foundation

/// 撮影した1枚と、そのとき使った構図と倍率。撮るとすぐ写真アプリへの保存を始める。
public struct Shot: Equatable, Sendable, Identifiable {
  public let id: Int
  public let photo: Data
  public let preset: CompositionPreset
  public let zoom: Double
  public var status: SaveStatus
  /// 「整える」を選んでいるか。撮ってすぐ保存した元の写真は変えない。
  public var isToned = false
  /// 整えた写真を、元の写真とは別に保存した結果。まだ保存していなければ nil。
  public var tonedStatus: SaveStatus?

  /// 整えるときのかけ方。整えないなら nil。
  public var tone: ShootingMode? { isToned ? preset.mode : nil }

  public init(
    id: Int, photo: Data, preset: CompositionPreset, zoom: Double, status: SaveStatus = .saving
  ) {
    self.id = id
    self.photo = photo
    self.preset = preset
    self.zoom = zoom
    self.status = status
  }
}

public enum SaveStatus: Equatable, Sendable {
  case saving, saved
  case failed(String)
}

public struct CameraState: Equatable, Sendable {
  /// セルフタイマーの秒数。選ばせない。
  public static let timerSeconds = 10
  /// 覚えておく写真の上限。メモリを使いすぎないようにする。
  public static let maxShots = 20

  public enum Phase: Equatable, Sendable {
    case idle, starting, denied, ready, capturing
    /// セルフタイマーの残り秒数。
    case counting(Int)
    case unavailable(String)
    /// 撮った写真を見ている。どの写真かは画面が持つ。
    case viewing
  }

  public var phase: Phase
  public var preset: CompositionPreset
  /// 今の倍率。構図を変えると、その構図の推奨に戻る。
  public var zoom: Double
  /// 明るさの補正（EV）。構図を変えても、次の写真でも引き継ぐ。
  public var exposure = 0.0
  /// タップで選んだピントの位置。nil なら構図の主役の位置に自動で合わせる。
  public var chosenFocus: CGPoint?
  /// このセッションで撮った写真。新しい順。左下のサムネイルと確認画面に使う。
  public var shots: [Shot]
  fileprivate var nextShotID: Int
  /// 撮影に失敗したときなど、ヒントの代わりに出す一言。
  public var notice: String?
  /// 点線を出すか。グリッドは常に出す。構図が変わるか、選んでいる構図をもう一度選ぶと出し直す。
  public var showsOutline = true
  /// セルフタイマーを使うか。人物モードだけで使い、モードを出たら切る。構図や写真が変わっても引き継ぐ。
  public var usesTimer = false

  public var preferences: Preferences

  /// `preset` を渡さなければ、設定の起動モードの先頭の構図で始める。
  public init(
    phase: Phase = .idle, preset: CompositionPreset? = nil, shots: [Shot] = [],
    notice: String? = nil, preferences: Preferences = Preferences()
  ) {
    let preset = preset ?? preferences.presets(for: preferences.startMode)[0]
    self.phase = phase
    self.preset = preset
    self.preferences = preferences
    self.zoom = preset.zoom
    self.shots = shots
    self.nextShotID = (shots.map(\.id).max() ?? -1) + 1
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
  /// 設定シートで変えた。今の構図は変えない。
  case preferencesChanged(Preferences)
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
  /// アプリが前面に戻った。
  case becameActive
  case captured(Data)
  case captureFailed(String)
  case saved(Shot.ID)
  case saveFailed(Shot.ID, String)
  case saveRetried(Shot.ID)
  case toneToggled(Shot.ID)
  case tonedSaveTapped(Shot.ID)
  case tonedSaved(Shot.ID)
  case tonedSaveFailed(Shot.ID, String)
  case viewerClosed
  case lastShotTapped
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
  case save(Shot.ID, Data)
  /// 整えた写真を、別の1枚として保存する。
  case saveToned(Shot.ID, Data, ShootingMode)
  case savePreferences(Preferences)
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
    return (next, launchAim(for: state))

  case (.starting, .cameraDenied):
    next.phase = .denied

  case (.starting, .cameraUnavailable(let message)):
    next.phase = .unavailable(message)

  // 撮影中と確認中は、写っている内容と構図がずれないように切り替えを受け付けない。
  case (.capturing, .presetSelected), (.capturing, .slid), (.capturing, .modeSelected),
    (.counting, .presetSelected), (.counting, .slid), (.counting, .modeSelected),
    (.viewing, .presetSelected), (.viewing, .slid), (.viewing, .modeSelected):
    break

  case (.capturing, .outlineToggled), (.counting, .outlineToggled):
    break

  case (_, .outlineToggled):
    next.showsOutline.toggle()

  case (_, .preferencesChanged(let preferences)):
    guard preferences != state.preferences else { break }
    next.preferences = preferences
    return (next, [.savePreferences(preferences)])

  case (_, .modeSelected(let mode)):
    guard mode != state.preset.mode, let first = state.preferences.presets(for: mode).first
    else { break }
    return select(first, in: state)

  // 選択中の構図をもう一度選んだら、推奨の倍率に戻し、点線も出し直す。
  case (.ready, .presetSelected(state.preset.id)):
    next.showsOutline = true
    return zoom(to: state.preset.zoom, in: next)

  case (_, .presetSelected(let id)):
    return select(.preset(id), in: state)

  case (_, .slid(let direction)):
    return select(neighbor(direction, in: state), in: state)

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

  // ほかのアプリがカメラを使っていて始められなかったときなどに、開き直さなくても直るようにする。
  case (.unavailable, .becameActive):
    next.phase = .starting
    return (next, [.startCamera])

  case (.ready, .shutterTapped):
    next.phase = .capturing
    next.notice = nil
    return (next, [.capture])

  // 保存を待たずに次を撮れるように、すぐ待機に戻る。
  case (.capturing, .captured(let photo)):
    let shot = Shot(id: state.nextShotID, photo: photo, preset: state.preset, zoom: state.zoom)
    next.nextShotID += 1
    next.phase = .ready
    next.shots.insert(shot, at: 0)
    // 保存が済んでいない写真は消さない。
    while next.shots.count > CameraState.maxShots,
      let oldest = next.shots.lastIndex(where: { $0.status == .saved })
    {
      next.shots.remove(at: oldest)
    }
    return (next, [.save(shot.id, photo)])

  case (.capturing, .captureFailed(let message)):
    next.phase = .ready
    next.notice = message

  // 保存の結果は、次の写真を撮っていたり見ていたりしても、その写真に反映する。
  case (_, .saved(let id)):
    guard let index = state.shots.firstIndex(where: { $0.id == id && $0.status == .saving })
    else { break }
    next.shots[index].status = .saved

  case (_, .saveFailed(let id, let message)):
    guard let index = state.shots.firstIndex(where: { $0.id == id && $0.status == .saving })
    else { break }
    next.shots[index].status = .failed(message)
    next.notice = message

  case (_, .saveRetried(let id)):
    guard let index = state.shots.firstIndex(where: { $0.id == id }),
      case .failed(let message) = state.shots[index].status
    else { break }
    next.shots[index].status = .saving
    if state.notice == message { next.notice = nil }
    return (next, [.save(id, state.shots[index].photo)])

  case (.ready, .lastShotTapped):
    if !state.shots.isEmpty { next.phase = .viewing }

  case (.viewing, .toneToggled(let id)):
    guard let index = state.shots.firstIndex(where: { $0.id == id }) else { break }
    next.shots[index].isToned.toggle()

  // 整え方は写真ごとに決まっているので、同じ写真を2枚保存させない。
  case (.viewing, .tonedSaveTapped(let id)):
    guard let index = state.shots.firstIndex(where: { $0.id == id }),
      let tone = state.shots[index].tone
    else { break }
    switch state.shots[index].tonedStatus {
    case .saving, .saved: return (state, [])
    case .failed(let message): if state.notice == message { next.notice = nil }
    case nil: break
    }
    next.shots[index].tonedStatus = .saving
    return (next, [.saveToned(id, state.shots[index].photo, tone)])

  case (_, .tonedSaved(let id)):
    guard let index = state.shots.firstIndex(where: { $0.id == id && $0.tonedStatus == .saving })
    else { break }
    next.shots[index].tonedStatus = .saved

  case (_, .tonedSaveFailed(let id, let message)):
    guard let index = state.shots.firstIndex(where: { $0.id == id && $0.tonedStatus == .saving })
    else { break }
    next.shots[index].tonedStatus = .failed(message)
    next.notice = message

  case (.viewing, .viewerClosed):
    next.phase = .ready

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
  next.showsOutline = true
  // 料理の写真がタイマーで遅れないように、人物モードを出たら切る。
  if preset.mode != .person { next.usesTimer = false }
  return (next, state.phase == .ready ? aim(for: next, from: state.preset.side) : [])
}

/// 横スライドで移動する先。同じモードの中だけを動き、端ではそれ以上動かない。
private func neighbor(_ direction: SlideDirection, in state: CameraState) -> CompositionPreset {
  let presets = state.preferences.presets(for: state.preset.mode)
  guard let index = presets.firstIndex(of: state.preset) else { return state.preset }
  let target = index + (direction == .next ? 1 : -1)
  return presets.indices.contains(target) ? presets[target] : state.preset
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

/// 起動の直後の設定。起動中に構図が変わっていることがあるので、カメラは必ず合わせ直す
/// （すでに合っていれば何も起きない）。ゆっくり寄っていく動きは見せない。
private func launchAim(for state: CameraState) -> [CameraEffect] {
  let focus = CameraEffect.setFocus(Focus(point: state.preset.guide.subject, isChosen: false))
  return [.useCamera(state.preset.side), .setZoom(state.zoom, smoothly: false)]
    + (state.exposure == 0 ? [] : [.setExposure(state.exposure)]) + [focus]
}
