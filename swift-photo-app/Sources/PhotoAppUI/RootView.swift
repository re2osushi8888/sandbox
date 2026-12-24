import PhotoAppCore
import SwiftUI

public struct RootView: View {
  let model: CameraModel

  public init(model: CameraModel) {
    self.model = model
  }

  public var body: some View {
    ZStack {
      Theme.night
      CameraScreen(model: model)
        .accessibilityHidden(isReviewing)
      if case .reviewing(let shot, let status) = model.state.phase {
        ReviewScreen(shot: shot, status: status, send: model.send)
          .transition(.opacity)
      }
    }
    .animation(.easeOut(duration: 0.2), value: isReviewing)
    .onGeometryChange(for: CGFloat.self) { proxy in
      let insets = proxy.safeAreaInsets
      let width = proxy.size.width + insets.leading + insets.trailing
      let height = proxy.size.height + insets.top + insets.bottom
      return height > 0 ? width / height : 0
    } action: { aspect in
      if aspect > 0 { model.screenAspect = aspect }
    }
    .task { model.send(.appeared) }
  }

  private var isReviewing: Bool {
    if case .reviewing = model.state.phase { true } else { false }
  }
}
