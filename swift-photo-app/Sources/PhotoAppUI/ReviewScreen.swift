import PhotoAppCore
import SwiftUI

/// 撮った写真を確認して保存する画面。アシスト線は見返すためのもので、写真には残らない。
struct ReviewScreen: View {
  let shot: Shot
  let status: SaveStatus
  let send: (CameraEvent) -> Void

  var body: some View {
    ZStack {
      ZStack {
        ShotImage(photo: shot.photo, maxPixel: 2622)
        LinearGradient(
          stops: [
            .init(color: .clear, location: 0.5),
            .init(color: Theme.night.opacity(0.92), location: 0.72),
          ], startPoint: .top, endPoint: .bottom)
        GuideOverlay(guide: shot.preset.guide, lineWidth: 2)
      }
      .ignoresSafeArea()

      VStack(spacing: 0) {
        Button {
          send(.reviewClosed)
        } label: {
          Image(systemName: "xmark")
            .font(.system(size: 16, weight: .semibold))
            .frame(width: 42, height: 42)
            .glassCapsule()
        }
        .accessibilityLabel("閉じる")
        .frame(maxWidth: .infinity, alignment: .leading)

        Spacer()

        Text("\(shot.preset.name)・\(shot.preset.zoomLabel)")
          .font(.system(size: 18, weight: .medium))
          .padding(.horizontal, 32)
          .frame(height: 46)
          .glassCapsule()

        Button(saveTitle) { send(.saveTapped) }
          .buttonStyle(PrimaryButtonStyle())
          .disabled(status == .saving || status == .saved)
          .opacity(status == .saved ? 0.55 : 1)
          .padding(.top, 34)

        if case .failed(let message) = status {
          Text(message)
            .font(.system(size: 14))
            .padding(.top, 12)
        }

        Button("もう一枚撮る") { send(.reviewClosed) }
          .font(.system(size: 17, weight: .medium))
          .frame(height: 48)
          .padding(.top, 8)
          .padding(.bottom, 64)
      }
      .buttonStyle(.plain)
      .foregroundStyle(Theme.line)
      .disabled(status == .saving)
      .padding(.horizontal, 24)
    }
    .sensoryFeedback(.success, trigger: status) { _, new in new == .saved }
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
