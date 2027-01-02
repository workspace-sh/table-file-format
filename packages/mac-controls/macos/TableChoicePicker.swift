// Several choices from a list (a multi-select's tags, a link to several
// rows) in a popover of the system's pointing at the cell: each choice
// with its tick and its tag, toggled as it's clicked, the list staying
// open until a click outside, Escape or Return. It's a quick choice, so a
// popover, not the inspector. src/index.tsx's MacChooseMany opens it.
//
// One choice (MacSelect) is the same list, so a choice looks the same
// whichever kind of field it is: its tags and its tick, and a click that
// picks it and closes.

import AppKit
import ImageIO
import SwiftUI

@objc(TableChoicePicker)
public final class TableChoicePicker: NSObject, NSPopoverDelegate {
  @objc public static let shared = TableChoicePicker()

  private var popover: NSPopover?
  private var done: (() -> Void)?

  /// Show `options` ({ value, label, color?, dot?, picture? }) with `selected` ticked, pointing at
  /// `rect` in `view`. `toggled` hears each pick; `done` the popover closing.
  @objc public func show(
    options: [[String: Any]],
    selected: [String],
    rect: NSRect,
    in view: NSView,
    toggled: @escaping (String) -> Void,
    done: @escaping () -> Void
  ) {
    present(options: options, selected: selected, rect: rect, in: view, single: false, toggled: toggled, done: done)
  }

  /// One of `options`, `selected` ticked: a click picks it (`chosen`) and closes.
  @objc public func showOne(
    options: [[String: Any]],
    selected: String?,
    rect: NSRect,
    in view: NSView,
    chosen: @escaping (String) -> Void,
    done: @escaping () -> Void
  ) {
    present(options: options, selected: selected.map { [$0] } ?? [], rect: rect, in: view, single: true, toggled: chosen, done: done)
  }

  private func present(
    options: [[String: Any]],
    selected: [String],
    rect: NSRect,
    in view: NSView,
    single: Bool,
    toggled: @escaping (String) -> Void,
    done: @escaping () -> Void
  ) {
    close()
    let model = ChoicesModel(
      options: options.compactMap { o in
        guard let value = o["value"] as? String else { return nil }
        return Choice(
          value: value, label: o["label"] as? String ?? value, color: o["color"] as? String, dot: o["dot"] as? String,
          picture: (o["picture"] as? String).flatMap(URL.init(string:)))
      },
      selected: Set(selected),
      single: single
    )
    model.toggled = toggled
    let popover = NSPopover()
    let host = NSHostingController(rootView: ChoicesList(model: model, close: { [weak self] in self?.close() }))
    if single { model.picked = { [weak self] in self?.close() } }
    host.sizingOptions = .preferredContentSize
    popover.contentViewController = host
    popover.behavior = .transient
    popover.delegate = self
    self.popover = popover
    self.done = done
    popover.show(relativeTo: rect, of: view, preferredEdge: .maxY)
    // The keyboard to the list, as a menu takes it when it opens: up, down,
    // Space, Return and Escape are its, not the table's under it.
    host.view.window?.makeKey()
  }

  @objc public func close() {
    popover?.close()
  }

  public func popoverDidClose(_ notification: Notification) {
    popover = nil
    let done = self.done
    self.done = nil
    done?()
  }

  @objc public var isShown: Bool { popover?.isShown ?? false }
}

private struct Choice: Identifiable, Equatable {
  let value: String
  let label: String
  /// A choice's, which its tag is drawn in.
  let color: String?
  /// A linked row's, before its name; or its picture.
  let dot: String?
  let picture: URL?
  var id: String { value }
}

private final class ChoicesModel: ObservableObject {
  let options: [Choice]
  @Published var selected: Set<String>
  /// One choice: a click picks it and the list closes.
  let single: Bool
  /// Linked rows, some with a picture or a dot: how wide a place each name has before it, so they start in line.
  let markWidth: CGFloat?
  /// The line it opens at: the first one ticked, else the first.
  let opensAt: String?
  var toggled: (String) -> Void = { _ in }
  var picked: () -> Void = {}

  init(options: [Choice], selected: Set<String>, single: Bool = false) {
    self.options = options
    self.markWidth = options.contains { $0.picture != nil } ? RowPicture.side : options.contains { $0.dot != nil } ? 12 : nil
    self.selected = selected
    self.single = single
    self.opensAt = (options.first { selected.contains($0.value) } ?? options.first)?.value
  }

  func toggle(_ value: String) {
    if single {
      selected = [value]
      toggled(value)
      picked()
      return
    }
    if selected.contains(value) { selected.remove(value) } else { selected.insert(value) }
    toggled(value)
  }
}

private struct ChoicesList: View {
  @ObservedObject var model: ChoicesModel
  let close: () -> Void
  @State private var focused: String?
  @FocusState private var hasKeyboard: Bool
  /// How far down the list is: near the line it opens at, then wherever it's scrolled, by the pointer or the keyboard.
  @State private var position = ScrollPosition(idType: String.self)
  /// Where the pointer was as a key last moved the line. A list scrolling under a still pointer isn't the pointer choosing one.
  @State private var pointerAtKey: NSPoint?

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 2) {
        ForEach(model.options) { choice in
          let on = model.selected.contains(choice.value)
          Button {
            focused = choice.value
            model.toggle(choice.value)
          } label: {
            HStack(spacing: 8) {
              Image(systemName: "checkmark")
                .font(.system(size: 11, weight: .semibold))
                .opacity(on ? 1 : 0)
                .frame(width: 14)
              if let width = model.markWidth {
                RowName(choice: choice, markWidth: width)
              } else {
                Tag(choice: choice)
              }
              Spacer(minLength: 0)
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .contentShape(Rectangle())
            // The row under the pointer, or the keyboard's: a neutral wash, as
            // a list's hover is, which leaves each tag its own colour. The
            // chosen one is its tick.
            .background(
              RoundedRectangle(cornerRadius: 6)
                .fill(focused == choice.value ? Color.primary.opacity(0.07) : .clear)
            )
          }
          .buttonStyle(.plain)
          .onHover { inside in if inside, NSEvent.mouseLocation != pointerAtKey { focused = choice.value } }
          .accessibilityAddTraits(on ? .isSelected : [])
        }
      }
      .scrollTargetLayout()
      .padding(6)
    }
    .scrollPosition($position)
    .frame(minWidth: 180, idealWidth: 220, maxWidth: 320, maxHeight: 360)
    // The popover's own glass lets the table under it show through the
    // tags; a thicker material behind the list keeps them on one ground.
    .background(.thickMaterial)
    .fixedSize(horizontal: false, vertical: true)
    // The keyboard, as a menu's: up and down move, Space toggles, Return and Escape close.
    .focusable()
    .focused($hasKeyboard)
    .focusEffectDisabled()
    .onKeyPress(.downArrow) { move(1); return .handled }
    .onKeyPress(.upArrow) { move(-1); return .handled }
    .onKeyPress(.space) {
      if let focused { model.toggle(focused) }
      return .handled
    }
    // Return picks the highlighted one in a list of one choice, and closes a list of several.
    .onKeyPress(.return) {
      if model.single, let focused { model.toggle(focused) } else { close() }
      return .handled
    }
    .onKeyPress(.escape) { close(); return .handled }
    // On the chosen one, when there is one, as a pop-up menu opens on its tick.
    .onAppear {
      focused = model.opensAt
      hasKeyboard = true
      // Named now rather than as the list is made: a position it starts with isn't gone to, and it opened at its top.
      if let line = model.opensAt { position.scrollTo(id: line, anchor: .center) }
    }
  }

  private func move(_ by: Int) {
    let values = model.options.map(\.value)
    guard !values.isEmpty else { return }
    let at = focused.flatMap { values.firstIndex(of: $0) } ?? -1
    let next = values[max(0, min(values.count - 1, at + by))]
    focused = next
    pointerAtKey = NSEvent.mouseLocation
    // With no anchor, only as far as it takes: a line already in view moves nothing.
    position.scrollTo(id: next)
  }
}

/// A choice's tag: its label on its colour, as the table draws it.
private struct Tag: View {
  let choice: Choice

  var body: some View {
    let tint = choice.color.map { Color(nsColor: ChoiceColour.of($0)) } ?? .secondary
    if choice.value.isEmpty {
      // No choice: its word, not a tag.
      Text(choice.label)
        .font(.system(size: 12))
        .foregroundStyle(.secondary)
        .padding(.vertical, 2)
    } else {
      Text(choice.label)
        .font(.system(size: 12, weight: .medium))
        .foregroundStyle(choice.color == nil ? Color.primary : tint)
        .padding(.horizontal, 8)
        .padding(.vertical, 2)
        .background(Capsule().fill(tint.opacity(choice.color == nil ? 0.12 : 0.22)))
    }
  }
}

/// A linked row by its name, its picture or its colour's dot before it. Only the name is read out.
private struct RowName: View {
  let choice: Choice
  let markWidth: CGFloat

  var body: some View {
    HStack(spacing: 6) {
      Group {
        if let picture = choice.picture {
          RowPicture(url: picture)
        } else {
          Image(nsImage: ChoiceColour.dot(choice.dot))
        }
      }
      .frame(width: markWidth)
      .accessibilityHidden(true)
      Text(choice.label)
        .font(.system(size: 12))
        .foregroundStyle(choice.value.isEmpty ? .secondary : .primary)
        .padding(.vertical, 2)
    }
  }
}

/// A linked row's picture, filling a square the height of its name. Its place is empty until it's read: once its
/// line has been on screen, away from the main thread, and no larger than it's drawn.
private struct RowPicture: View {
  static let side: CGFloat = 18
  let url: URL
  @State private var seen = false
  @State private var image: NSImage?

  var body: some View {
    Color.clear
      .frame(width: Self.side, height: Self.side)
      .overlay {
        if let image { Image(nsImage: image).resizable().aspectRatio(contentMode: .fill) }
      }
      .clipShape(RoundedRectangle(cornerRadius: 4))
      .onScrollVisibilityChange(threshold: 0.01) { if $0 { seen = true } }
      .task(id: seen) {
        guard seen, image == nil else { return }
        image = await SmallPicture.read(url, side: Self.side)
      }
  }
}

private enum SmallPicture {
  static func read(_ url: URL, side: CGFloat) async -> NSImage? {
    guard let data = await bytes(of: url) else { return nil }
    return await Task.detached(priority: .utility) { make(data, side: side) }.value
  }

  private static func bytes(of url: URL) async -> Data? {
    if url.isFileURL { return await Task.detached(priority: .utility) { try? Data(contentsOf: url, options: .mappedIfSafe) }.value }
    guard let (data, response) = try? await URLSession.shared.data(from: url) else { return nil }
    if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) { return nil }
    return data
  }

  /// Decoded at twice its size, for a Retina screen; a wide or tall one larger, since it's cropped to its middle.
  private static func make(_ data: Data, side: CGFloat) -> NSImage? {
    guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
      let about = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = about[kCGImagePropertyPixelWidth] as? CGFloat, let height = about[kCGImagePropertyPixelHeight] as? CGFloat,
      width > 0, height > 0
    else { return NSImage(data: data) }  // An SVG, which NSImage draws at any size.
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: min(side * 2 * max(width, height) / min(width, height), 512),
    ]
    guard let small = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
    return NSImage(cgImage: small, size: NSSize(width: small.width, height: small.height))
  }
}

/// The table's choice colours (EnumColor) as the system's, and a choice's dot
/// where a menu or a form names it.
enum ChoiceColour {
  static func of(_ name: String) -> NSColor {
    switch name {
    case "brown": return .systemBrown
    case "red": return .systemRed
    case "orange": return .systemOrange
    case "yellow": return .systemYellow
    case "lime": return NSColor(srgbRed: 0.55, green: 0.78, blue: 0.2, alpha: 1)
    case "green": return .systemGreen
    case "mint": return .systemMint
    case "teal": return .systemTeal
    case "cyan": return .systemCyan
    case "blue": return .systemBlue
    case "indigo": return .systemIndigo
    case "purple": return .systemPurple
    case "pink": return .systemPink
    // Gray, and a name this reader doesn't know (SPEC section 4).
    default: return .systemGray
    }
  }

  /// Drawn as it's shown, so it follows light and dark. Not a template: a menu would fill that with its text's colour.
  /// Nil is a dot's room, with nothing in it.
  static func dot(_ name: String?) -> NSImage {
    let color = name.map(of) ?? .clear
    let image = NSImage(size: NSSize(width: 12, height: 12), flipped: false) { rect in
      color.setFill()
      NSBezierPath(ovalIn: rect).fill()
      return true
    }
    image.isTemplate = false
    return image
  }
}

/// A choice by its name, the dot of its colour before it. Where any of a list's choices has one (`dotted`), the
/// rest keep a dot's room, so the names start in line. Only the name is read out.
struct ChoiceName: View {
  let label: String
  let color: String?
  let dotted: Bool

  init(_ label: String, color: String?, dotted: Bool) {
    self.label = label
    self.color = color
    self.dotted = dotted
  }

  var body: some View {
    if dotted {
      Label { Text(label) } icon: { Image(nsImage: ChoiceColour.dot(color)).accessibilityHidden(true) }
        .labelStyle(.titleAndIcon)
    } else {
      Text(label)
    }
  }
}

// MARK: A calendar's controls

private final class CalendarControlsModel: ObservableObject {
  @Published var range = "month"
  @Published var canPrevious = true
  @Published var canNext = true
  @Published var canToday = true
  var send: (String) -> Void = { _ in }
}

private struct CalendarControlsContent: View {
  @ObservedObject var model: CalendarControlsModel

  var body: some View {
    HStack(spacing: 10) {
      Spacer(minLength: 0)
      Picker("Range", selection: Binding(get: { model.range }, set: { model.send($0) })) {
        Text("Month").tag("month")
        Text("Week").tag("week")
        Text("Agenda").tag("agenda")
      }
      .pickerStyle(.segmented)
      .labelsHidden()
      .fixedSize()
      // One capsule, as on iOS.
      HStack(spacing: 0) {
        Button { model.send("previous") } label: {
          Image(systemName: "chevron.backward").frame(width: 32, height: 28).contentShape(Rectangle())
        }
        .accessibilityLabel("Previous")
        .disabled(!model.canPrevious)
        Button { model.send("today") } label: {
          Text("Today").frame(width: 50, height: 28).contentShape(Rectangle())
        }
        .disabled(!model.canToday)
        Button { model.send("next") } label: {
          Image(systemName: "chevron.forward").frame(width: 32, height: 28).contentShape(Rectangle())
        }
        .accessibilityLabel("Next")
        .disabled(!model.canNext)
      }
      .buttonStyle(.plain)
      .glassEffect(.regular.interactive(), in: .capsule)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}

/// The range as the system's segmented control, and Previous, Today and
/// Next as its button group. Drawn by SwiftUI and told what to show by React.
@objc(TableCalendarControlsView)
public final class TableCalendarControlsView: NSView {
  private let model = CalendarControlsModel()

  @objc public var selectedRange: String = "month" { didSet { model.range = selectedRange } }
  @objc public var canPrevious: Bool = true { didSet { model.canPrevious = canPrevious } }
  @objc public var canNext: Bool = true { didSet { model.canNext = canNext } }
  @objc public var canToday: Bool = true { didSet { model.canToday = canToday } }
  @objc public var onCommand: (([AnyHashable: Any]?) -> Void)?

  public override init(frame: NSRect) {
    super.init(frame: frame)
    model.send = { [weak self] command in self?.onCommand?(["command": command]) }
    let host = NSHostingView(rootView: CalendarControlsContent(model: model))
    host.sizingOptions = []
    host.frame = bounds
    host.autoresizingMask = [.width, .height]
    addSubview(host)
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }
}
