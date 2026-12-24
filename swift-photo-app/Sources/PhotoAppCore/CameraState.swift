import CoreGraphics
import Foundation

/// 撮影した1枚と、そのとき使った構図。
public struct Shot: Equatable, Sendable {
  public let photo: Data
  public let preset: CompositionPreset

  public init(photo: Data, preset: CompositionPreset) {
    self.photo = photo
    self.preset = preset
  }
}

public enum SaveStatus: Equatable, Sendable {
  case unsaved, saving, saved
  case failed(String)
}

public struct CameraState: Equatable, Sendable {
  public enum Phase: Equatable, Sendable {
    case idle, starting, denied, ready, capturing
    case unavailable(String)
    case reviewing(Shot, SaveStatus)
  }

  public var phase: Phase
  public var preset: CompositionPreset
  /// 明るさの補正（EV）。構図を変えても、次の写真でも引き継ぐ。
  public var exposure = 0.0
  /// タップで選んだピントの位置。nil なら構図の主役の位置に自動で合わせる。
  public var chosenFocus: CGPoint?
  /// 最後に写真へ保存した1枚。左下のサムネイルに出す。
  public var lastSaved: Shot?
  /// 撮影に失敗したときなど、ヒントの代わりに出す一言。
  public var notice: String?

  public init(
    phase: Phase = .idle, preset: CompositionPreset = .cCurve, lastSaved: Shot? = nil,
    notice: String? = nil
  ) {
    self.phase = phase
    self.preset = preset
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
  case slid(SlideDirection)
  case exposureChanged(Double)
  case focusTapped(CGPoint)
  /// 写している場所が大きく変わった。
  case sceneChanged
  case shutterTapped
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
  case setZoom(Double)
  case setExposure(Double)
  case setFocus(Focus)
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
    return (next, aim(for: state.preset))

  case (.starting, .cameraDenied):
    next.phase = .denied

  case (.starting, .cameraUnavailable(let message)):
    next.phase = .unavailable(message)

  // 撮影中と確認中は、写っている内容と構図がずれないように切り替えを受け付けない。
  case (.capturing, .presetSelected), (.capturing, .slid),
    (.reviewing, .presetSelected), (.reviewing, .slid):
    break

  case (_, .presetSelected(let id)):
    return select(.food(id), in: state)

  case (_, .slid(let direction)):
    return select(state.preset.neighbor(direction), in: state)

  case (.ready, .exposureChanged(let value)):
    next.exposure = Exposure.normalized(value)
    return (next, next.exposure == state.exposure ? [] : [.setExposure(next.exposure)])

  case (.ready, .focusTapped(let point)):
    next.chosenFocus = point
    return (next, [.setFocus(Focus(point: point, isChosen: true))])

  case (.ready, .sceneChanged):
    guard state.chosenFocus != nil else { break }
    next.chosenFocus = nil
    return (next, [.setFocus(Focus(point: state.preset.guide.subject, isChosen: false))])

  case (.ready, .shutterTapped):
    next.phase = .capturing
    next.notice = nil
    return (next, [.capture])

  case (.capturing, .captured(let photo)):
    next.phase = .reviewing(Shot(photo: photo, preset: state.preset), .unsaved)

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
  next.notice = nil
  next.chosenFocus = nil
  return (next, state.phase == .ready ? aim(for: preset) : [])
}

/// 構図に合わせたカメラの設定。
private func aim(for preset: CompositionPreset) -> [CameraEffect] {
  [.setZoom(preset.zoom), .setFocus(Focus(point: preset.guide.subject, isChosen: false))]
}
