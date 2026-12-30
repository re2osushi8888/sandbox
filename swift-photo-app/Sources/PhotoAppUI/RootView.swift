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
        ReviewScreen(
          shot: shot, status: status, showsOutline: model.state.showsOutline, send: model.send
        )
        .transition(.opacity)
      }
    }
    .animation(.easeOut(duration: 0.2), value: isReviewing)
    .task { model.send(.appeared) }
  }

  private var isReviewing: Bool {
    if case .reviewing = model.state.phase { true } else { false }
  }
}
