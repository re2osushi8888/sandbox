import ImageIO
import PhotoAppCore
import SwiftUI
import UniformTypeIdentifiers

/// 撮った写真を見返す画面。アシスト線は見返すためのもので、写真には残らない。
struct ShotViewer: View {
  /// 新しい順。
  let shots: [Shot]
  let send: (CameraEvent) -> Void
  @State private var currentID: Shot.ID?
  /// 写真をそのまま見るために、線は最初は隠す。
  @State private var showsLines = false
  @State private var isPinching = false
  /// 整えてもほとんど変わらない写真。押しても反応がないと思われないように、そう伝える。
  @State private var subtleID: Shot.ID?
  @Environment(\.openURL) private var openURL

  /// 右に「保存」と「アルバム」を並べても重ならない幅。
  private static let mainWidth: CGFloat = 136
  private static let photosURL = URL(string: "photos-redirect://")!

  init(shots: [Shot], send: @escaping (CameraEvent) -> Void) {
    self.shots = shots
    self.send = send
    _currentID = State(initialValue: shots.first?.id)
  }

  private var current: Shot? { shots.first { $0.id == currentID } }
  private var currentIndex: Int { shots.firstIndex { $0.id == currentID } ?? 0 }

  var body: some View {
    PhotoFrameLayout {
      pager
    } bottom: {
      VStack(spacing: 8) {
        captionRow
        filmStrip
        mainRow.padding(.horizontal, 20)
          .frame(maxHeight: .infinity)
      }
      .padding(.top, 12)
    } background: {
      if let current {
        PhotoBackdrop(photo: current.photo)
      } else {
        BackdropView(backdrop: nil)
      }
    }
    .sensoryFeedback(.selection, trigger: currentID)
    .sensoryFeedback(.selection, trigger: current?.isToned)
    .sensoryFeedback(trigger: current) { old, new in
      old?.id == new?.id && old?.tonedStatus == .saving && new?.tonedStatus == .saved
        ? .success : nil
    }
    .task(id: toneKey) { await checkTone() }
  }

  private var toneKey: [Int?] { [currentID, current?.isToned == true ? 1 : 0] }

  private func checkTone() async {
    subtleID = nil
    guard let current, let mode = current.tone else { return }
    let photo = current.photo
    let isSubtle = await Task.detached {
      BundledPhotos.downsampled(photo, maxPixel: 200)
        .map { PhotoToner.isSubtle($0, mode: mode) } ?? false
    }.value
    if isSubtle, !Task.isCancelled { subtleID = current.id }
  }

  private var pager: some View {
    ScrollView(.horizontal) {
      LazyHStack(spacing: 0) {
        ForEach(shots) { shot in
          ShotPage(
            shot: shot, showsLines: showsLines, isPinching: $isPinching,
            close: { send(.viewerClosed) }
          )
          .containerRelativeFrame(.horizontal)
          .frame(maxHeight: .infinity)
        }
      }
      .scrollTargetLayout()
    }
    .scrollTargetBehavior(.paging)
    .scrollPosition(id: $currentID)
    .scrollIndicators(.hidden)
    .scrollDisabled(isPinching)
  }

  private var captionRow: some View {
    HStack(spacing: 8) {
      // 明るい写真の上では黄色い文字が読みにくいので、失敗は印で見分ける。
      if failure != nil {
        Image(systemName: "exclamationmark.circle.fill")
          .foregroundStyle(Theme.ink, Theme.accent)
          .accessibilityHidden(true)
      }
      VStack(alignment: .leading, spacing: 1) {
        if let technique {
          Text(technique)
            .font(.system(size: 18, weight: .bold))
            .lineLimit(1)
        }
        Text(caption)
          .font(.system(size: technique == nil ? 15 : 13, weight: .semibold))
          // 保存できなかった理由は、直し方まで読めるように2行まで出す。
          .lineLimit(failure != nil ? 2 : 1)
      }
      .minimumScaleFactor(0.75)
      .accessibilityElement(children: .combine)
      Spacer(minLength: 8)
      if let current {
        ToneToggleButton(isOn: current.isToned) { send(.toneToggled(current.id)) }
      }
      OutlineToggleButton(isOn: showsLines, label: showsLines ? "線を隠す" : "線を重ねる") {
        showsLines.toggle()
      }
    }
    .padding(.leading, 20)
    .padding(.trailing, 14)
    .frame(height: 44)
  }

  /// 構図の名前。ほかのお知らせを出しているあいだは出さない。
  private var technique: String? {
    guard let current, failure == nil, subtleID != current.id else { return nil }
    return current.preset.technique
  }

  private var caption: String {
    guard let current else { return "" }
    if let failure { return failure }
    if subtleID == current.id { return "ほとんど変わりません" }
    return "\(current.preset.name)・\(Zoom.label(current.zoom))"
  }

  /// 保存できなかった理由。整えた写真の失敗は、整えているあいだだけ出す。
  private var failure: String? {
    guard let current else { return nil }
    if case .failed(let message) = current.status { return message }
    if current.isToned, case .failed(let message) = current.tonedStatus { return message }
    return nil
  }

  /// 1枚のときは、ほかの部分が動かないように場所だけ空ける。
  @ViewBuilder private var filmStrip: some View {
    if shots.count > 1 {
      GeometryReader { proxy in
        // ページと必ずそろうように、スクロールさせず今の1枚が中央に来る位置へずらす。
        HStack(spacing: 6) {
          ForEach(shots) { shot in thumbnail(shot) }
        }
        .frame(width: proxy.size.width, alignment: .leading)
        .offset(x: (proxy.size.width - 42) / 2 - CGFloat(currentIndex) * 48)
        .animation(.snappy, value: currentIndex)
      }
      .clipped()
      .frame(height: 56)
    } else {
      Color.clear.frame(height: 56)
    }
  }

  private func thumbnail(_ shot: Shot) -> some View {
    let isCurrent = shot.id == currentID
    return Button {
      withAnimation(.snappy) { currentID = shot.id }
    } label: {
      ShotImage(photo: shot.photo, maxPixel: 200, tone: shot.tone)
        .frame(width: 42, height: 56)
        .clipShape(.rect(cornerRadius: 8))
        .overlay {
          RoundedRectangle(cornerRadius: 8)
            .strokeBorder(Theme.accent, lineWidth: 2)
            .opacity(isCurrent ? 1 : 0)
        }
    }
    .buttonStyle(.plain)
    .accessibilityLabel("\((shots.firstIndex(where: { $0.id == shot.id }) ?? 0) + 1)枚目")
    .accessibilityAddTraits(isCurrent ? .isSelected : [])
  }

  private var mainRow: some View {
    ZStack {
      HStack(spacing: 0) {
        SheetButton(title: "戻る", systemImage: "camera", accessibilityLabel: "撮影に戻る") {
          send(.viewerClosed)
        }
        Spacer()
        if let current, current.isToned {
          tonedSaveButton(current)
        }
        SheetButton(
          title: "アルバム", systemImage: "photo.on.rectangle", accessibilityLabel: "写真アプリ"
        ) { openURL(Self.photosURL) }
      }
      // 左右のボタンと重ならないように、文字の大きさは固定する。
      mainAction.dynamicTypeSize(...DynamicTypeSize.large)
    }
  }

  /// 整えた写真を、別の1枚として保存する。整えているあいだだけ「アルバム」の左に出す。
  @ViewBuilder private func tonedSaveButton(_ shot: Shot) -> some View {
    switch shot.tonedStatus {
    case .saved:
      SheetButton(title: "保存済み", systemImage: "checkmark") {}
        .disabled(true)
    case .saving:
      SheetButton(title: "保存中", systemImage: "square.and.arrow.down") {}
        .disabled(true)
        .opacity(0.5)
    case .failed, nil:
      SheetButton(
        title: "保存", systemImage: "square.and.arrow.down", accessibilityLabel: "整えた写真を保存"
      ) { send(.tonedSaveTapped(shot.id)) }
    }
  }

  @ViewBuilder private var mainAction: some View {
    if let current {
      if case .failed = current.status {
        Button("もう一度保存") { send(.saveRetried(current.id)) }
          .buttonStyle(PrimaryButtonStyle())
          .frame(width: Self.mainWidth)
      } else {
        ShareButton(shot: current)
          .frame(width: Self.mainWidth)
      }
    }
  }
}

/// 1枚ぶんのページ。ピンチで拡大し、指を離すと戻る。下にスワイプすると閉じる。
private struct ShotPage: View {
  let shot: Shot
  let showsLines: Bool
  @Binding var isPinching: Bool
  let close: () -> Void
  /// 途中で打ち切られても必ず false に戻るので、拡大したままにならない。
  @GestureState private var isMagnifying = false
  @State private var scale: CGFloat = 1
  @State private var anchor = UnitPoint.center
  /// 拡大してピントを見るための、縮小していない写真。拡大しているあいだだけ持つ。
  @State private var detail: CGImage?

  private static let maxScale: CGFloat = 4

  var body: some View {
    ZStack {
      ShotImage(photo: shot.photo, maxPixel: 1800, tone: shot.tone)
      if let detail {
        FillImage(image: Image(decorative: detail, scale: 1))
      }
      if showsLines {
        GuideOverlay(
          guide: shot.preset.guide, lineWidth: 2, showsOutline: true, side: shot.preset.side)
      }
    }
    .scaleEffect(scale, anchor: anchor)
    .contentShape(Rectangle())
    .gesture(pinch)
    .simultaneousGesture(swipeDown)
    .onChange(of: isMagnifying) { _, isMagnifying in
      isPinching = isMagnifying
      guard !isMagnifying else { return }
      withAnimation(.spring(duration: 0.35, bounce: 0.15)) { scale = 1 }
    }
    .task(id: scale > 1) {
      if scale > 1 {
        let (photo, tone) = (shot.photo, shot.tone)
        let image = await Task.detached {
          BundledPhotos.rendered(photo, maxPixel: 4032, tone: tone)
        }.value
        // 読み込む前に指を離していたら出さない。残ると、あとで整えても古い写真が上に重なったままになる。
        if !Task.isCancelled { detail = image }
      } else {
        // 戻るアニメーションのあいだは、拡大した写真を残す。
        try? await Task.sleep(for: .milliseconds(500))
        if !Task.isCancelled { detail = nil }
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(shot.preset.name)の写真")
    .accessibilityValue(shot.isToned ? "整えた写真" : "")
    .accessibilityAddTraits(.isImage)
  }

  private var pinch: some Gesture {
    MagnifyGesture()
      .updating($isMagnifying) { _, isMagnifying, _ in isMagnifying = true }
      .onChanged { value in
        anchor = value.startAnchor
        scale = min(max(value.magnification, 1), Self.maxScale)
      }
  }

  /// 横に動かすページめくりとぶつからないように、縦にはっきり動いたときだけ閉じる。
  private var swipeDown: some Gesture {
    DragGesture(minimumDistance: 20)
      .onEnded { value in
        let (dx, dy) = (value.translation.width, value.translation.height)
        guard scale == 1, !isPinching, dy > 100, dy > abs(dx) * 2 else { return }
        close()
      }
  }
}

/// 写真を、受け取った相手のアプリで写真として扱える形で送る。
private struct ShareButton: View {
  let shot: Shot
  @State private var preview: Image?

  var body: some View {
    ShareLink(
      item: SharedPhoto(shot),
      preview: SharePreview("写真", image: preview ?? Image(systemName: "photo"))
    ) {
      HStack(spacing: 6) {
        Image(systemName: "square.and.arrow.up")
        Text("送る")
      }
    }
    .buttonStyle(PrimaryButtonStyle())
    .task(id: [shot.id, shot.isToned ? 1 : 0]) {
      let (photo, tone) = (shot.photo, shot.tone)
      let image = await Task.detached {
        BundledPhotos.rendered(photo, maxPixel: 300, tone: tone)
      }.value
      if !Task.isCancelled { preview = image.map { Image(decorative: $0, scale: 1) } }
    }
  }
}

/// 送るときの写真。撮ったままの形式（JPEG か HEIC）のファイルとして渡す。整えるのは、送る直前に行う。
private struct SharedPhoto: Transferable {
  let id: Shot.ID
  let data: Data
  let tone: ShootingMode?
  let type: UTType

  init(_ shot: Shot) {
    id = shot.id
    data = shot.photo
    tone = shot.tone
    let identifier = CGImageSourceCreateWithData(shot.photo as CFData, nil)
      .flatMap { CGImageSourceGetType($0) }
    type =
      identifier.flatMap { UTType($0 as String) }.flatMap {
        $0.conforms(to: .heic) ? .heic : nil
      } ?? .jpeg
  }

  static var transferRepresentation: some TransferRepresentation {
    FileRepresentation(exportedContentType: .jpeg) { try $0.file() }
      .exportingCondition { $0.type == .jpeg }
    FileRepresentation(exportedContentType: .heic) { try $0.file() }
      .exportingCondition { $0.type == .heic }
  }

  private func file() throws -> SentTransferredFile {
    let url = FileManager.default.temporaryDirectory
      .appendingPathComponent("photo-\(id)\(tone == nil ? "" : "-toned")")
      .appendingPathExtension(type.preferredFilenameExtension ?? "jpg")
    try (tone.map { try PhotoToner.tone(data, mode: $0) } ?? data).write(to: url)
    return SentTransferredFile(url)
  }
}
