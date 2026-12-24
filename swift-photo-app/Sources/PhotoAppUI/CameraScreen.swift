import PhotoAppCore
import SwiftUI

struct CameraScreen: View {
  let model: CameraModel
  @State private var showsTips = false
  @State private var showsExamples = false
  @State private var drag: ViewfinderDrag?
  @GestureState private var isDragging = false
  @Namespace private var selection
  @Environment(\.openURL) private var openURL

  private var state: CameraState { model.state }

  var body: some View {
    ZStack {
      viewfinder.ignoresSafeArea()
      controls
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
    ZStack {
      model.camera.makePreview()
      LinearGradient(
        stops: [
          .init(color: Theme.night.opacity(0.45), location: 0),
          .init(color: .clear, location: 0.2),
          .init(color: .clear, location: 0.6),
          .init(color: Theme.night.opacity(0.75), location: 0.85),
        ], startPoint: .top, endPoint: .bottom)
      if showsGuide {
        GuideOverlay(guide: state.preset.guide)
          .id(state.preset.id)
          .transition(.opacity)
        ExposureIndicator(
          exposure: state.exposure, isAdjusting: isDragging && drag?.isVertical == true
        ) { model.send(.exposureChanged($0)) }
        .padding(.trailing, 10)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .trailing)
        .offset(y: -150)
      }
    }
    .contentShape(Rectangle())
    .gesture(viewfinderDrag)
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

  private var controls: some View {
    VStack(spacing: 0) {
      header
      Spacer()
      message
      Spacer()
      hintRow
      presetPicker.padding(.top, 20)
      shutterRow.padding(.top, 28)
    }
    .foregroundStyle(Theme.line)
    .padding(.horizontal, 18)
    .padding(.bottom, 20)
  }

  private var header: some View {
    VStack(alignment: .leading, spacing: 6) {
      Label("料理", systemImage: "fork.knife")
        .font(.system(size: 15, weight: .medium))
        .padding(.horizontal, 16)
        .frame(height: 34)
        .glassCapsule()
        .frame(maxWidth: .infinity)
      Text("料理カメラ")
        .font(.system(size: 28, weight: .bold))
        .shadow(color: .black.opacity(0.3), radius: 4)
    }
    .allowsHitTesting(false)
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

  private var hintRow: some View {
    HStack(spacing: 10) {
      Button {
        showsExamples = true
      } label: {
        Text("作例")
          .font(.system(size: 15, weight: .semibold))
          .frame(width: 58, height: 42)
          .glassCapsule()
      }
      .buttonStyle(.plain)
      .accessibilityLabel("\(state.preset.name)の作例")
      Text(state.notice ?? state.preset.hint)
        .font(.system(size: 15, weight: .medium))
        .lineLimit(1)
        .minimumScaleFactor(0.8)
        .padding(.horizontal, 16)
        .frame(height: 42)
        .glassCapsule()
        .frame(maxWidth: .infinity)
        .allowsHitTesting(false)
      Text(state.preset.zoomLabel)
        .font(.system(size: 17, weight: .bold))
        .contentTransition(.numericText())
        .frame(width: 58, height: 42)
        .glassCapsule()
        .allowsHitTesting(false)
        .accessibilityLabel("ズーム \(state.preset.zoomLabel)")
    }
  }

  private var presetPicker: some View {
    HStack(spacing: 0) {
      ForEach(CompositionPreset.food) { preset in
        let isSelected = preset == state.preset
        Button {
          model.send(.presetSelected(preset.id))
        } label: {
          Text(preset.name)
            .font(.system(size: 15, weight: isSelected ? .bold : .medium))
            .frame(maxWidth: .infinity)
            .frame(height: 40)
            .background {
              if isSelected {
                Capsule().fill(Theme.accent)
                  .matchedGeometryEffect(id: "selection", in: selection)
              }
            }
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
      }
    }
    .padding(4)
    .glassCapsule()
  }

  private var shutterRow: some View {
    ZStack {
      HStack {
        lastSavedButton
        Spacer()
        Button {
          showsTips = true
        } label: {
          Label("コツ", systemImage: "book")
            .font(.system(size: 16, weight: .semibold))
            .padding(.horizontal, 18)
            .frame(height: 46)
            .glassCapsule()
        }
        .buttonStyle(.plain)
      }
      shutterButton
    }
  }

  @ViewBuilder private var lastSavedButton: some View {
    if let shot = state.lastSaved {
      Button {
        model.send(.lastSavedTapped)
      } label: {
        ShotImage(photo: shot.photo, maxPixel: 400)
          .frame(width: 68, height: 68)
          .clipShape(.rect(cornerRadius: 14))
          .overlay(
            RoundedRectangle(cornerRadius: 14).strokeBorder(Theme.line.opacity(0.5)))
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
        Circle().fill(Theme.line).padding(8)
          .scaleEffect(state.phase == .capturing ? 0.85 : 1)
      }
      .frame(width: 84, height: 84)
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
