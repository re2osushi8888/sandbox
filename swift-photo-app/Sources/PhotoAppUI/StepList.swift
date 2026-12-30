import SwiftUI

/// 番号をつけた手順の一覧。コツと、撮り方の説明で使う。
struct StepList: View {
  let steps: [String]

  var body: some View {
    VStack(spacing: 0) {
      ForEach(Array(steps.enumerated()), id: \.offset) { index, step in
        if index > 0 { Divider().padding(.leading, 62) }
        HStack(spacing: 15) {
          Text("\(index + 1)")
            .font(.system(size: 16, weight: .bold))
            .foregroundStyle(Theme.accentText)
            .frame(width: 30, height: 30)
            .background(Theme.accent.opacity(0.3), in: Circle())
          Text(step)
            .font(.system(size: 16, weight: .medium))
            .fixedSize(horizontal: false, vertical: true)
          Spacer(minLength: 0)
        }
        .padding(.horizontal, 17)
        .padding(.vertical, 6)
        .frame(minHeight: 46)
      }
    }
    .padding(.vertical, 2)
    .background(Theme.card, in: .rect(cornerRadius: 18))
  }
}
