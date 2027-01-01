import PhotoAppCore
import SwiftUI

/// 設定。変えたらその場で反映して保存するので、保存ボタンはない。
struct SettingsSheet: View {
  let preferences: Preferences
  let change: (Preferences) -> Void

  var body: some View {
    List {
      Group {
        Text("設定")
          .font(.system(size: 24, weight: .bold))
          .padding(.top, 16)
        Text("起動したときのモード")
          .font(.system(size: 16, weight: .semibold))
        Picker("起動したときのモード", selection: startMode) {
          ForEach(ShootingMode.allCases, id: \.self) { Text($0.name).tag($0) }
        }
        .pickerStyle(.segmented)
        .labelsHidden()
        Text("撮り方の並び順")
          .font(.system(size: 16, weight: .semibold))
          .padding(.top, 14)
        Text("右のつまみで動かせます。いちばん上が、モードを選んだときに最初に出ます。")
          .font(.system(size: 13))
          .foregroundStyle(Theme.ink.opacity(0.7))
      }
      .listRowBackground(Color.clear)
      .listRowSeparator(.hidden)
      .moveDisabled(true)

      ForEach(ShootingMode.allCases, id: \.self) { mode in
        Section {
          ForEach(preferences.presets(for: mode)) { preset in
            HStack(spacing: 10) {
              PresetCover(preset: preset, fallback: Theme.sketch.opacity(0.4))
              Text(preset.name)
                .font(.system(size: 16))
            }
          }
          .onMove { from, to in
            var ids = preferences.presets(for: mode).map(\.id)
            ids.move(fromOffsets: from, toOffset: to)
            var next = preferences
            next.setOrder(ids, for: mode)
            change(next)
          }
          .listRowBackground(Theme.card)
        } header: {
          Text(mode.name)
            .font(.system(size: 14, weight: .semibold))
            .foregroundStyle(Theme.ink.opacity(0.7))
            .textCase(nil)
        }
      }

      Button("並び順を元に戻す") {
        var next = preferences
        next.resetOrder()
        change(next)
      }
      .font(.system(size: 14))
      .foregroundStyle(Theme.ink.opacity(preferences.hasDefaultOrder ? 0.3 : 0.7))
      .disabled(preferences.hasDefaultOrder)
      .frame(maxWidth: .infinity)
      .buttonStyle(.plain)
      .listRowBackground(Color.clear)
      .listRowSeparator(.hidden)
      .moveDisabled(true)
    }
    .scrollContentBackground(.hidden)
    #if os(iOS)
      .listStyle(.insetGrouped)
      // つまみをいつも出す。
      .environment(\.editMode, .constant(.active))
    #endif
    .creamSheet()
  }

  private var startMode: Binding<ShootingMode> {
    Binding(
      get: { preferences.startMode },
      set: {
        var next = preferences
        next.startMode = $0
        change(next)
      })
  }
}
