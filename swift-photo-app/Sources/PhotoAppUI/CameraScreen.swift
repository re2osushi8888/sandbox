import PhotoAppCore
import SwiftUI

struct CameraScreen: View {
  let model: CameraModel
  @State private var showsTips = false
  @State private var showsExamples = false
  @State private var showsSettings = false
  @State private var drag: ViewfinderDrag?
  @State private var pinch: ViewfinderPinch?
  @GestureState private var isDragging = false
  @GestureState private var isPinching = false
  @Environment(\.openURL) private var openURL
  @Environment(\.scenePhase) private var scenePhase
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var dimsViewfinder = false
  /// 写真の上に、いま出している文。
  @State private var message: String?
  @State private var hintRequests = 0

  private var state: CameraState { model.state }
  private var presets: [CompositionPreset] { state.preferences.presets(for: state.preset.mode) }

  var body: some View {
    PhotoFrameLayout {
      viewfinder
      cameraProblem
    } bottom: {
      VStack(spacing: 5) {
        controlRow.padding(.horizontal, 14)
          .locked(isCounting)
        PresetDial(presets: presets, selected: state.preset) {
          // 描き直されない部品から呼ばれるので、今の状態は呼ばれた時点で読む。
          // 選んでいる撮り方をもう一度押したら、説明を出し直す。
          if $0 == model.state.preset.id { hintRequests += 1 }
          model.send(.presetSelected($0))
          return model.state.preset.id
        }
        .equatable()
        .locked(isCounting)
        // モードや並びが変わったら作り直して、選んでいる構図を中央に置く。
        .id(presets.map(\.id))
        // 余った高さはシャッターの上下に分け、一か所だけが広く空かないようにする。
        shutterRow.padding(.horizontal, 20)
          .frame(maxHeight: .infinity)
      }
      .padding(.top, 12)
    } background: {
      LiveBackdrop(model: model)
    }
    .animation(.snappy(duration: 0.3), value: state.preset)
    .sensoryFeedback(.selection, trigger: state.preset)
    .sensoryFeedback(.selection, trigger: state.exposure == 0)
    .onChange(of: state.phase == .capturing) { _, isCapturing in
      guard isCapturing else { return }
      dimsViewfinder = true
      Task {
        try? await Task.sleep(for: .milliseconds(100))
        withAnimation(.easeOut(duration: 0.12)) { dimsViewfinder = false }
      }
    }
    .task(id: hintTrigger) {
      // 説明は点線のことなので、線を隠しているときは出さない。
      guard hintTrigger.isCameraOn, state.showsOutline else {
        message = nil
        return
      }
      await show(state.preset.hint, for: 3)
    }
    .task(id: state.notice) {
      if let notice = state.notice {
        await show(notice, for: 5)
      } else if message != state.preset.hint {
        message = nil
      }
    }
    .onChange(of: scenePhase) { _, phase in
      model.send(phase == .active ? .becameActive : .becameInactive)
    }
    .sheet(isPresented: $showsExamples) { ExamplesSheet(preset: state.preset) }
    .sheet(isPresented: $showsSettings) {
      SettingsSheet(preferences: state.preferences) { model.send(.preferencesChanged($0)) }
    }
    .sheet(isPresented: $showsTips) {
      TipsSheet(mode: state.preset.mode) { article in
        showsTips = false
        // 選んでいる撮り方と同じでも、説明を出し直す。
        if article.presetID != nil { hintRequests += 1 }
        if let presetID = article.presetID { model.send(.presetSelected(presetID)) }
        if let zoom = article.zoom { model.send(.zoomSelected(zoom)) }
      }
    }
  }

  private var viewfinder: some View {
    GeometryReader { proxy in
      ZStack {
        model.camera.makePreview()
        if showsGuide {
          GuideOverlay(guide: state.preset.guide, showsOutline: state.showsOutline)
            .equatable()
            .id(state.preset.id)
            .transition(.opacity)
          if let focus = state.chosenFocus {
            FocusMark()
              .id("\(focus)")
              .position(x: focus.x * proxy.size.width, y: focus.y * proxy.size.height)
          }
          ExposureIndicator(
            exposure: state.exposure,
            isAdjusting: isDragging && !isPinching && drag?.isVertical == true
          ) { model.send(.exposureChanged($0)) }
          .padding(.trailing, 8)
          .frame(maxWidth: .infinity, alignment: .trailing)
        }
      }
      .overlay { Color.black.opacity(dimsViewfinder ? 0.55 : 0).allowsHitTesting(false) }
      .overlay(alignment: .bottom) {
        // 画面のほかの部分の動きに影響しないように、この中だけで動かす。
        ZStack { messageCapsule }
          .animation(.easeOut(duration: 0.3), value: message)
      }
      .overlay(alignment: .bottom) { countdownNumber }
      .accessibilityElement(children: .contain)
      .accessibilityIdentifier("viewfinder")
      .contentShape(Rectangle())
      .gesture(viewfinderDrag)
      .simultaneousGesture(viewfinderPinch)
      .simultaneousGesture(
        SpatialTapGesture().onEnded { tap in
          model.send(
            .focusTapped(
              CGPoint(x: tap.location.x / proxy.size.width, y: tap.location.y / proxy.size.height)))
        }
      )
      .allowsHitTesting(!isCounting)
    }
  }

  /// 数秒離れた場所からでも読めるように大きく出す。顔にかからないよう、写真の下に寄せる。
  @ViewBuilder private var countdownNumber: some View {
    if case .counting(let remaining) = state.phase {
      Text("\(remaining)")
        .font(.system(size: 120, weight: .bold).monospacedDigit())
        .foregroundStyle(Theme.line)
        .shadow(color: .black.opacity(0.5), radius: 6)
        .padding(.bottom, 16)
        .allowsHitTesting(false)
        .accessibilityLabel("あと\(remaining)秒")
    }
  }

  /// 横スライドで構図、縦スライドで明るさを変える。向きは動かし始めに決め、途中では変えない。
  private var viewfinderDrag: some Gesture {
    DragGesture(minimumDistance: 12)
      .updating($isDragging) { _, isDragging, _ in isDragging = true }
      .onChanged { value in
        let current = track(value)
        guard !current.isCancelled else { return }
        guard current.isVertical else {
          // 指を離すのを待たず、一定以上動いた時点で1回だけ切り替える。
          if !current.didSlide, abs(value.translation.width) >= Self.slideDistance {
            drag?.didSlide = true
            slide(value)
          }
          return
        }
        model.send(
          .exposureChanged(
            Exposure.dragged(from: current.exposure, translation: value.translation.height)))
      }
      .onEnded { value in
        let current = track(value)
        // 素早く払った操作は、動いている途中で届く前に終わることがあるので、離したときにも受け付ける。
        guard !current.isVertical, !current.isCancelled, !current.didSlide,
          abs(value.translation.width) >= 30
        else { return }
        slide(value)
      }
  }

  private static let slideDistance: CGFloat = 40

  private func slide(_ value: DragGesture.Value) {
    model.send(.slid(value.translation.width < 0 ? .next : .previous))
  }

  /// 2本指で倍率を変える。
  private var viewfinderPinch: some Gesture {
    MagnifyGesture()
      .updating($isPinching) { _, isPinching, _ in isPinching = true }
      .onChanged { value in
        let start: ViewfinderPinch
        if let pinch, pinch.startLocation == value.startLocation {
          start = pinch
        } else {
          // 構図が戻ると倍率も戻るので、倍率を記録する前に取り消す。
          cancelDrag()
          start = ViewfinderPinch(startLocation: value.startLocation, zoom: state.zoom)
          pinch = start
        }
        model.send(.zoomChanged(start.zoom * value.magnification))
      }
      .onEnded { _ in pinch = nil }
  }

  /// 1本目の指の動きをスライドと受け取っていたら、なかったことにする。
  private func cancelDrag() {
    guard isDragging, let current = drag, !current.isCancelled else { return }
    drag?.isCancelled = true
    if current.isVertical {
      model.send(.exposureChanged(current.exposure))
    } else if current.didSlide {
      model.send(.presetSelected(current.preset))
    }
  }

  /// 指を置いた位置が変わっていたら、新しいスライドとして記録し直す。
  private func track(_ value: DragGesture.Value) -> ViewfinderDrag {
    if let drag, drag.startTouch == value.startLocation { return drag }
    let new = ViewfinderDrag(
      startTouch: value.startLocation,
      isVertical: abs(value.translation.height) > abs(value.translation.width),
      exposure: state.exposure,
      preset: state.preset.id,
      isCancelled: isPinching)
    drag = new
    return new
  }

  /// 撮り方の説明とお知らせ。写真に重なるので、読み終わるころに消す。
  @ViewBuilder private var messageCapsule: some View {
    if let message, !isCounting {
      let isHint = message == state.preset.hint
      VStack(spacing: 2) {
        // 撮り方を選ぶたびに目に入るようにして、使ううちに構図の名前を覚えられるようにする。
        if isHint {
          Text(state.preset.technique)
            .font(.system(size: 20, weight: .bold))
        }
        Text(message)
          .font(.system(size: 15, weight: .semibold))
      }
      .lineLimit(1)
      .minimumScaleFactor(0.8)
      .padding(.horizontal, isHint ? 24 : 16)
      .frame(height: isHint ? 62 : 36)
      .accessibilityElement(children: .combine)
      // 白いお皿の上でも文字が読めるように、下地を暗くする。
      .background(Theme.night.opacity(0.5), in: Capsule())
      .glassCapsule()
      .padding(.horizontal, 14)
      .padding(.bottom, 14)
      .allowsHitTesting(false)
      .id(message)
      .transition(.opacity)
    }
  }

  private func show(_ text: String, for seconds: Double) async {
    message = text
    try? await Task.sleep(for: .seconds(seconds))
    // 途中でほかの文に変わっていたら、そちらを消さない。
    if !Task.isCancelled, message == text { message = nil }
  }

  /// これが変わるたびに、撮り方の説明を出し直す。
  private struct HintTrigger: Equatable {
    let preset: CompositionPreset.ID
    let isCameraOn: Bool
    let requests: Int
  }

  private var hintTrigger: HintTrigger {
    let isCameraOn =
      switch state.phase {
      case .idle, .starting, .denied, .unavailable: false
      case .ready, .capturing, .counting, .viewing: true
      }
    return HintTrigger(
      preset: state.preset.id, isCameraOn: isCameraOn, requests: hintRequests)
  }

  /// 左にモード、中央に倍率、右に点線の切り替え。倍率が画面の中央から動かないようにする。
  private var controlRow: some View {
    ZStack {
      zoomButtons
      HStack {
        modeMenu
        Spacer(minLength: 0)
        outlineToggle
      }
    }
  }

  private var modeMenu: some View {
    Menu {
      ForEach(ShootingMode.allCases, id: \.self) { mode in
        Button {
          model.send(.modeSelected(mode))
        } label: {
          if mode == state.preset.mode {
            Label(mode.name, systemImage: "checkmark")
          } else {
            Text(mode.name)
          }
        }
      }
      Divider()
      Button {
        showsSettings = true
      } label: {
        Label("設定", systemImage: "gearshape")
      }
    } label: {
      HStack(spacing: 4) {
        Text(state.preset.mode.name)
          .font(.system(size: 14, weight: .semibold))
        Image(systemName: "chevron.down")
          .font(.system(size: 10, weight: .bold))
      }
      .foregroundStyle(Theme.line)
      .padding(.horizontal, 12)
      .frame(height: 36)
      .glassCapsule()
      .frame(minWidth: 44, minHeight: 44)
      .contentShape(Rectangle())
    }
    .menuIndicator(.hidden)
    .buttonStyle(.plain)
    .accessibilityLabel("モード \(state.preset.mode.name)")
  }

  private var outlineToggle: some View {
    OutlineToggleButton(
      isOn: state.showsOutline, label: state.showsOutline ? "線を隠す" : "線を表示"
    ) { model.send(.outlineToggled) }
  }

  private var zoomButtons: some View {
    let active = Zoom.activeStop(for: state.zoom, side: state.preset.side)
    return HStack(spacing: 0) {
      ForEach(Zoom.stops(for: state.preset.side), id: \.self) { stop in
        zoomButton(stop, isActive: stop == active)
      }
    }
    .padding(.horizontal, 4)
    .background { Color.clear.frame(height: 36).glassCapsule() }
    .sensoryFeedback(.selection, trigger: active)
  }

  /// 選ばれているボタンには、ピンチや構図で変わった今の倍率を出す。
  private func zoomButton(_ stop: Double, isActive: Bool) -> some View {
    let value = isActive ? state.zoom : stop
    return Button {
      model.send(.zoomSelected(stop))
    } label: {
      Text(isActive ? Zoom.label(value) : Zoom.number(value))
        .font(.system(size: isActive ? 14 : 13, weight: .bold).monospacedDigit())
        .foregroundStyle(isActive ? Theme.accent : Theme.line)
        .fixedSize()
        .frame(width: 48, height: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel("倍率 \(Zoom.label(value))")
    .accessibilityAddTraits(isActive ? .isSelected : [])
  }

  /// カメラを使えないときの案内。
  @ViewBuilder private var cameraProblem: some View {
    switch state.phase {
    case .denied:
      VStack(spacing: 20) {
        Text("カメラを使えるようにしてください").font(.system(size: 18, weight: .semibold))
        #if os(iOS)
          Button("設定を開く") {
            if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
          }
          .buttonStyle(PrimaryButtonStyle())
          .frame(width: 200)
        #endif
      }
    case .unavailable(let text):
      Text(text).font(.system(size: 18, weight: .semibold))
    default:
      EmptyView()
    }
  }

  private var shutterRow: some View {
    ZStack {
      HStack {
        latestShotButton.locked(isCounting)
        Spacer()
        HStack(spacing: 0) {
          SheetButton(title: "作例", systemImage: "rectangle.portrait.on.rectangle.portrait") {
            showsExamples = true
          }
          SheetButton(title: "コツ", systemImage: "book") { showsTips = true }
        }
        .padding(.horizontal, 6)
        .glassCapsule()
        .locked(isCounting)
      }
      shutterButton
    }
    .overlay {
      if state.preset.mode == .person {
        // サムネイル（56）の右端とシャッター（70）の左端の真ん中。サムネイルがなくても動かさない。
        GeometryReader { proxy in
          timerButton
            .locked(isCounting)
            .position(x: (56 + proxy.size.width / 2 - 35) / 2, y: proxy.size.height / 2)
        }
      }
    }
  }

  private var timerButton: some View {
    Button {
      model.send(.timerToggled)
    } label: {
      HStack(spacing: 3) {
        Image(systemName: "timer")
          .font(.system(size: 18, weight: .semibold))
        if state.usesTimer {
          Text("\(CameraState.timerSeconds)")
            .font(.system(size: 14, weight: .bold).monospacedDigit())
        }
      }
      .foregroundStyle(state.usesTimer ? Theme.accent : Theme.line)
      .padding(.horizontal, 8)
      .frame(minWidth: 36, minHeight: 36)
      .glassCapsule()
      .frame(minWidth: 44, minHeight: 44)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(state.usesTimer ? "セルフタイマーをやめる" : "セルフタイマーを使う")
  }

  /// 新しい写真は、小さく弾むように出す。
  private var latestShotButton: some View {
    ZStack {
      if let shot = state.shots.first {
        Button {
          model.send(.lastShotTapped)
        } label: {
          ShotImage(photo: shot.photo, maxPixel: 400)
            .frame(width: 56, height: 56)
            .clipShape(.rect(cornerRadius: 12))
            .overlay(
              RoundedRectangle(cornerRadius: 12).strokeBorder(Theme.line.opacity(0.5))
            )
            .overlay(alignment: .topTrailing) {
              if case .failed = shot.status { failureBadge }
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel("撮った写真を見る")
        .id(shot.id)
        .transition(
          reduceMotion
            ? .identity
            : .asymmetric(
              insertion: .scale(scale: 0.6).combined(with: .opacity), removal: .identity)
        )
      }
    }
    .frame(width: 56, height: 56)
    .animation(reduceMotion ? nil : .snappy(duration: 0.25), value: state.shots.first?.id)
    .sensoryFeedback(.success, trigger: state.shots.first?.status) { _, new in new == .saved }
  }

  private var failureBadge: some View {
    Image(systemName: "exclamationmark")
      .font(.system(size: 11, weight: .heavy))
      .foregroundStyle(Theme.ink)
      .frame(width: 20, height: 20)
      .background(Theme.accent, in: Circle())
      .overlay(Circle().strokeBorder(Theme.night, lineWidth: 2))
      .offset(x: 6, y: -6)
      .accessibilityLabel("保存できませんでした")
  }

  private var shutterButton: some View {
    Button {
      model.send(.shutterTapped)
    } label: {
      ZStack {
        Circle().strokeBorder(Theme.line, lineWidth: 4)
        if isCounting {
          RoundedRectangle(cornerRadius: 6).fill(Theme.line).padding(23)
        } else {
          Circle().fill(Theme.line).padding(7)
            .scaleEffect(state.phase == .capturing ? 0.85 : 1)
        }
      }
      .frame(width: 70, height: 70)
      .contentShape(Circle())
    }
    .buttonStyle(.plain)
    .disabled(state.phase != .ready && !isCounting)
    .opacity(state.phase == .ready || state.phase == .capturing || isCounting ? 1 : 0.4)
    .sensoryFeedback(.impact, trigger: state.phase == .capturing) { _, capturing in capturing }
    .accessibilityLabel(isCounting ? "タイマーを止める" : "撮影")
  }

  private var isCounting: Bool {
    if case .counting = state.phase { true } else { false }
  }

  private var showsGuide: Bool {
    switch state.phase {
    case .denied, .unavailable, .viewing: false
    case .idle, .starting, .ready, .capturing, .counting: true
    }
  }
}

extension View {
  /// セルフタイマーで数えているあいだ、触れなくして薄くする。
  fileprivate func locked(_ isLocked: Bool) -> some View {
    disabled(isLocked).opacity(isLocked ? 0.4 : 1)
  }
}

/// 進行中のスライド操作。
private struct ViewfinderDrag {
  let startTouch: CGPoint
  let isVertical: Bool
  /// 動かし始めたときの明るさ。
  let exposure: Double
  /// 動かし始めたときの構図。
  let preset: CompositionPreset.ID
  /// 構図を切り替え済みか。1回のスライドで切り替えるのは1つだけ。
  var didSlide = false
  /// 途中でピンチに変わったスライドは、構図も明るさも変えない。
  var isCancelled: Bool
}

/// 進行中のピンチ操作。
private struct ViewfinderPinch {
  let startLocation: CGPoint
  /// 始めたときの倍率。
  let zoom: Double
}

/// タップしてピントを合わせた位置。
private struct FocusMark: View {
  @State private var isSettled = false

  var body: some View {
    RoundedRectangle(cornerRadius: 6)
      .strokeBorder(Theme.line, lineWidth: 1.5)
      .frame(width: 72, height: 72)
      .shadow(color: .black.opacity(0.4), radius: 2)
      .scaleEffect(isSettled ? 1 : 1.4)
      .opacity(isSettled ? 0.8 : 0)
      .onAppear { withAnimation(.easeOut(duration: 0.25)) { isSettled = true } }
      .allowsHitTesting(false)
      .accessibilityHidden(true)
  }
}
