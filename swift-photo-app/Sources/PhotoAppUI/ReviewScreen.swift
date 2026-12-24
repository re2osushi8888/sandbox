import PhotoAppCore
import SwiftUI

/// 撮った写真を確認して保存する画面。アシスト線は見返すためのもので、写真には残らない。
struct ReviewScreen: View {
  let shot: Shot
  let status: SaveStatus
  let send: (CameraEvent) -> Void

  var body: some View {
    PhotoFrameLayout {
      ZStack {
        Text(title)
          .font(.system(size: 15, weight: .semibold))
          .padding(.horizontal, 16)
          .frame(height: 36)
          .glassCapsule()
        Button {
          send(.reviewClosed)
        } label: {
          Image(systemName: "xmark")
            .font(.system(size: 17, weight: .semibold))
            .frame(width: 42, height: 42)
            .glassCapsule()
        }
        .accessibilityLabel("閉じる")
        .frame(maxWidth: .infinity, alignment: .leading)
      }
    } photo: {
      ShotImage(photo: shot.photo, maxPixel: 1800)
      GuideOverlay(guide: shot.preset.guide, lineWidth: 2)
    } bottom: {
      VStack(spacing: 4) {
        Button(saveTitle) { send(.saveTapped) }
          .buttonStyle(PrimaryButtonStyle())
          .disabled(status == .saving || status == .saved)
          .opacity(status == .saved ? 0.55 : 1)
        Button("もう一枚撮る") { send(.reviewClosed) }
          .font(.system(size: 17, weight: .medium))
          .frame(height: 48)
      }
      .padding(.horizontal, 20)
    } background: {
      PhotoBackdrop(photo: shot.photo)
    }
    .buttonStyle(.plain)
    .disabled(status == .saving)
    .sensoryFeedback(.success, trigger: status) { _, new in new == .saved }
  }

  private var title: String {
    if case .failed(let message) = status { return message }
    return "\(shot.preset.name)・\(shot.preset.zoomLabel)"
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
