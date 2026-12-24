import PhotoAppCore
import SwiftUI

struct CameraScreen: View {
  let model: CameraModel
  @State private var showsTips = false
  @State private var showsExamples = false
  @State private var drag: ViewfinderDrag?
  @GestureState private var isDragging = false
  @Environment(\.openURL) private var openURL

  private var state: CameraState { model.state }

  var body: some View {
    PhotoFrameLayout {
      topBar
    } photo: {
      viewfinder
      message
    } bottom: {
      VStack(spacing: 18) {
        presetPicker
        shutterRow
      }
    } background: {
      LiveBackdrop(model: model)
    }
    .animation(.snappy(duration: 0.3), value: state.preset)
    .sensoryFeedback(.selection, trigger: state.preset)
    .sensoryFeedback(.selection, trigger: state.exposure == 0)
    .sheet(isPresented: $showsExamples) { ExamplesSheet(preset: state.preset) }
    .sheet(isPresented: $showsTips) {
      TipsSheet { presetID in
        showsTips = false
        model.send(.presetSelected(presetID))
      }
    }
  }

  private var viewfinder: some View {
    GeometryReader { proxy in
      ZStack {
        model.camera.makePreview()
        if showsGuide {
          GuideOverlay(guide: state.preset.guide)
            .id(state.preset.id)
            .transition(.opacity)
          if let focus = state.chosenFocus {
            FocusMark()
              .id("\(focus)")
              .position(x: focus.x * proxy.size.width, y: focus.y * proxy.size.height)
          }
          ExposureIndicator(
            exposure: state.exposure, isAdjusting: isDragging && drag?.isVertical == true
          ) { model.send(.exposureChanged($0)) }
          .padding(.trailing, 8)
          .frame(maxWidth: .infinity, alignment: .trailing)
        }
      }
      .contentShape(Rectangle())
      .gesture(viewfinderDrag)
      .simultaneousGesture(
        SpatialTapGesture().onEnded { tap in
          model.send(
            .focusTapped(
              CGPoint(x: tap.location.x / proxy.size.width, y: tap.location.y / proxy.size.height)))
        })
    }
  }

  /// 横スライドで構図、縦スライドで明るさを変える。向きは動かし始めに決め、途中では変えない。
  private var viewfinderDrag: some Gesture {
    DragGesture(minimumDistance: 12)
      .updating($isDragging) { _, isDragging, _ in isDragging = true }
      .onChanged { value in
        let current = track(value)
        guard current.isVertical else { return }
        model.send(
          .exposureChanged(
            Exposure.dragged(from: current.exposure, translation: value.translation.height)))
      }
      .onEnded { value in
        guard !track(value).isVertical, abs(value.translation.width) >= 30 else { return }
        model.send(.slid(value.translation.width < 0 ? .next : .previous))
      }
  }

  /// 指を置いた位置が変わっていたら、新しいスライドとして記録し直す。
  private func track(_ value: DragGesture.Value) -> ViewfinderDrag {
    if let drag, drag.startTouch == value.startLocation { return drag }
    let new = ViewfinderDrag(
      startTouch: value.startLocation,
      isVertical: abs(value.translation.height) > abs(value.translation.width),
      exposure: state.exposure)
    drag = new
    return new
  }

  private var topBar: some View {
    HStack(spacing: 12) {
      Text(state.notice ?? state.preset.hint)
        .font(.system(size: 17, weight: .semibold))
        .lineLimit(1)
        .minimumScaleFactor(0.8)
      Spacer(minLength: 0)
      Text(state.preset.zoomLabel)
        .font(.system(size: 15, weight: .bold))
        .contentTransition(.numericText())
        .opacity(0.7)
        .accessibilityLabel("ズーム \(state.preset.zoomLabel)")
    }
  }

  /// カメラを使えないときの案内。
  @ViewBuilder private var message: some View {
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

  /// 目の前の料理に近い写真を選ぶと、線・ズーム・ピントの位置がまとめて決まる。
  private var presetPicker: some View {
    HStack(spacing: 8) {
      ForEach(CompositionPreset.food) { preset in
        let isSelected = preset == state.preset
        Button {
          model.send(.presetSelected(preset.id))
        } label: {
          VStack(spacing: 5) {
            FillImage(image: preset.cover)
              .frame(height: 46)
              .clipShape(.rect(cornerRadius: 10))
              .overlay {
                RoundedRectangle(cornerRadius: 10)
                  .strokeBorder(Theme.accent, lineWidth: isSelected ? 3 : 0)
              }
            Text(preset.name)
              .font(.system(size: 12, weight: isSelected ? .bold : .medium))
              .lineLimit(1)
              .minimumScaleFactor(0.8)
          }
          .shadow(color: .black.opacity(0.35), radius: 3)
          .opacity(isSelected ? 1 : 0.8)
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
      }
    }
  }

  private var shutterRow: some View {
    ZStack {
      HStack {
        lastSavedButton
        Spacer()
        HStack(spacing: 0) {
          sheetButton("作例", systemImage: "photo.on.rectangle") { showsExamples = true }
          sheetButton("コツ", systemImage: "book") { showsTips = true }
        }
        .padding(.horizontal, 6)
        .glassCapsule()
      }
      shutterButton
    }
  }

  private func sheetButton(
    _ title: String, systemImage: String, action: @escaping () -> Void
  ) -> some View {
    Button(action: action) {
      VStack(spacing: 5) {
        Image(systemName: systemImage)
          .font(.system(size: 20))
          .frame(height: 24)
        Text(title).font(.system(size: 12, weight: .medium))
      }
      .frame(width: 54, height: 56)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(title)
  }

  @ViewBuilder private var lastSavedButton: some View {
    if let shot = state.lastSaved {
      Button {
        model.send(.lastSavedTapped)
      } label: {
        ShotImage(photo: shot.photo, maxPixel: 400)
          .frame(width: 56, height: 56)
          .clipShape(.rect(cornerRadius: 12))
          .overlay(
            RoundedRectangle(cornerRadius: 12).strokeBorder(Theme.line.opacity(0.5)))
      }
      .buttonStyle(.plain)
      .accessibilityLabel("最後に保存した写真")
    }
  }

  private var shutterButton: some View {
    Button {
      model.send(.shutterTapped)
    } label: {
      ZStack {
        Circle().strokeBorder(Theme.line, lineWidth: 4)
        Circle().fill(Theme.line).padding(7)
          .scaleEffect(state.phase == .capturing ? 0.85 : 1)
      }
      .frame(width: 76, height: 76)
      .contentShape(Circle())
    }
    .buttonStyle(.plain)
    .disabled(state.phase != .ready)
    .opacity(state.phase == .ready || state.phase == .capturing ? 1 : 0.4)
    .sensoryFeedback(.impact, trigger: state.phase == .capturing) { _, capturing in capturing }
    .accessibilityLabel("撮影")
  }

  private var showsGuide: Bool {
    switch state.phase {
    case .denied, .unavailable, .reviewing: false
    case .idle, .starting, .ready, .capturing: true
    }
  }
}

/// 進行中のスライド操作。
private struct ViewfinderDrag {
  let startTouch: CGPoint
  let isVertical: Bool
  /// 動かし始めたときの明るさ。
  let exposure: Double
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
