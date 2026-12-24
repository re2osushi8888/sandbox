import PhotoAppUI
import SwiftUI

@main
struct PhotoAppMain: App {
  @State private var model = PhotoAppMain.makeModel()

  var body: some Scene {
    WindowGroup {
      RootView(model: model)
        .preferredColorScheme(.dark)
    }
  }

  @MainActor private static func makeModel() -> CameraModel {
    #if targetEnvironment(simulator)
      CameraModel(camera: DemoCamera(), savePhoto: PhotoLibrary.save)
    #else
      CameraModel(camera: LiveCamera(), savePhoto: PhotoLibrary.save)
    #endif
  }
}
