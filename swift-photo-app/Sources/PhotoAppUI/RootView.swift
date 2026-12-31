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
        .accessibilityHidden(isViewing)
      if isViewing {
        ShotViewer(shots: model.state.shots, send: model.send)
          .transition(.opacity)
      }
    }
    .animation(.easeOut(duration: 0.2), value: isViewing)
    .task { model.send(.appeared) }
  }

  private var isViewing: Bool { model.state.phase == .viewing }
}
