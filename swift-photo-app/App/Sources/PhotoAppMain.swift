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
      let model = CameraModel.stored(camera: DemoCamera(), savePhoto: PhotoLibrary.save)
    #else
      let model = CameraModel.stored(camera: LiveCamera(), savePhoto: PhotoLibrary.save)
    #endif
    // 画面が出るのを待たずに、カメラの起動を始める。
    model.start()
    return model
  }
}
