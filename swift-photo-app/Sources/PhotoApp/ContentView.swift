import SwiftUI

struct ContentView: View {
  @State private var camera = CameraModel()

  var body: some View {
    ZStack {
      Color.black
      if camera.isAuthorized {
        CameraPreview(session: camera.session)
      }
      VStack {
        Spacer()
        statusText
          .padding(.bottom, 8)
        shutterButton
          .padding(.bottom, 24)
      }
      .foregroundStyle(.white)
    }
    .ignoresSafeArea()
    .task {
      await camera.start()
    }
  }

  @ViewBuilder
  private var statusText: some View {
    if !camera.isAuthorized {
      Text("カメラへのアクセスを許可してください（システム設定 > プライバシーとセキュリティ > カメラ）")
        .multilineTextAlignment(.center)
    } else if let message = camera.errorMessage {
      Text(message)
    } else if let url = camera.lastSavedURL {
      Text("保存しました: \(url.lastPathComponent)")
    }
  }

  private var shutterButton: some View {
    Button {
      camera.capturePhoto()
    } label: {
      Circle()
        .strokeBorder(.white, lineWidth: 4)
        .background(Circle().fill(.white.opacity(0.3)))
        .frame(width: 72, height: 72)
    }
    .buttonStyle(.plain)
    .disabled(!camera.isReady)
    .keyboardShortcut(.space, modifiers: [])
  }
}
