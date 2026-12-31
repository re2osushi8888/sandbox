import PhotoAppCore
import SwiftUI

/// 撮った写真を確認して保存する画面。アシスト線は見返すためのもので、写真には残らない。
struct ReviewScreen: View {
  let shot: Shot
  let status: SaveStatus
  let showsOutline: Bool
  let send: (CameraEvent) -> Void

  var body: some View {
    PhotoFrameLayout {
      ShotImage(photo: shot.photo, maxPixel: 1800)
      GuideOverlay(
        guide: shot.preset.guide, lineWidth: 2, showsOutline: showsOutline, side: shot.preset.side)
    } bottom: {
      VStack(spacing: 4) {
        Text(title)
          .font(.system(size: 15, weight: .semibold))
          .padding(.horizontal, 16)
          .frame(height: 36)
          .glassCapsule()
        Spacer(minLength: 8)
        Button(saveTitle) { send(.saveTapped) }
          .buttonStyle(PrimaryButtonStyle())
          .disabled(status == .saving || status == .saved)
          .opacity(status == .saved ? 0.55 : 1)
        Button("もう一枚撮る") { send(.reviewClosed) }
          .font(.system(size: 17, weight: .medium))
          .frame(height: 48)
      }
      .padding(.horizontal, 20)
      .padding(.top, 12)
    } background: {
      PhotoBackdrop(photo: shot.photo)
    }
    .buttonStyle(.plain)
    .disabled(status == .saving)
    .sensoryFeedback(.success, trigger: status) { _, new in new == .saved }
  }

  private var title: String {
    if case .failed(let message) = status { return message }
    return "\(shot.preset.name)・\(Zoom.label(shot.zoom))"
  }

  private var saveTitle: String {
    switch status {
    case .unsaved: "写真に保存"
    case .saving: "保存中…"
    case .saved: "保存しました"
    case .failed: "もう一度保存"
    }
  }
}
