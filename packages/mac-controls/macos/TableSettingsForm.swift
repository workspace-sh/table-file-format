// A settings form in the inspector: the system's grouped form, as the
// iOS app's is (any Mac app drawing the .table library's views: the demo
// and Workspace). table-ui describes a field's settings, a new field and a
// view's settings as sections of rows (its SettingsForm slot); the app
// sends them here as JSON with their words, and what's changed, pressed,
// removed or moved comes back as an event naming the row.

import CoreImage
import CoreImage.CIFilterBuiltins
import SwiftUI

public struct SettingsOptionData: Decodable, Equatable {
  var value: String
  var label: String
  var disabled: Bool?
  /// What it looks like (src/marks.ts): before its name.
  var color: String?
  var symbol: String?
  var emoji: String?
  var picture: String?

  var look: ChoiceLook { ChoiceLook(color: color, symbol: symbol, emoji: emoji, picture: picture.flatMap(URL.init(string:))) }
}

/// Who a row picks, drawn before its words: a "person", by their initials on a colour of theirs, or a figure for
/// someone who has given no name; or a "group".
public struct SettingsSwatchData: Decodable, Equatable {
  var kind: String
  var initials: String?
  var color: String?
}

/// One row, of any kind: "text", "info", "choice", "toggle", "compound", "action", "link" or "qr".
public struct SettingsRowData: Decodable, Equatable, Identifiable {
  var kind: String
  public var id: String
  var label: String?
  /// A text's, an info's or a choice's value.
  var value: String?
  /// A toggle's.
  var on: Bool?
  var placeholder: String?
  var autoFocus: Bool?
  /// A text that Return submits (adding to a list): the whole row, its label its placeholder.
  var submits: Bool?
  /// A text of several lines (a file's source, to repair): an editor the row's width, in a
  /// monospaced face, under its label. Return is a new line.
  var multiline: Bool?
  var grows: Bool?
  var options: [SettingsOptionData]?
  /// A choice's: "menu", "inline" or "segmented".
  var style: String?
  /// A compound's controls.
  var parts: [SettingsRowData]?
  /// An action's: "add" or "destructive".
  var role: String?
  var disabled: Bool?
  /// A link's: what it's set to, before its chevron.
  var detail: String?
  /// One of the settings of the switch above it: set in from it. They come and go with
  /// that switch, so the form opens and closes them in place.
  var under: Bool?
  /// A toggle's or a link's: who it picks.
  var swatch: SettingsSwatchData?
  /// An info's buttons, at its trailing edge; given (even empty), its value goes under its label.
  var actions: [SettingsRowData]?
}

public struct SettingsSectionData: Decodable, Equatable, Identifiable {
  public var id: String
  var title: String?
  var footer: String?
  var rows: [SettingsRowData]
  /// Its compound rows can be removed, and reordered.
  var removable: Bool
  var movable: Bool
}

public struct SettingsFormData: Decodable, Equatable {
  /// Changes with the form shown, so what was typed in one isn't carried to the next.
  var key: String
  var title: String
  var cancel: String?
  var confirm: String?
  var confirmDisabled: Bool?
  var removeLabel: String
  var moveUpLabel: String
  var moveDownLabel: String
  var sections: [SettingsSectionData]
}

public final class TableSettingsFormModel: ObservableObject {
  @Published public var data: SettingsFormData?
  public init() {}
  /// What happened: `what` ("change", "submit", "toggle", "press",
  /// "remove", "move", "cancel", "confirm"), the row or section it was on, and its value.
  public var send: ([String: Any]) -> Void = { _ in }
}

private struct TextRow: View {
  let row: SettingsRowData
  let compact: Bool
  let send: ([String: Any]) -> Void
  @State private var text: String
  @FocusState private var focused: Bool

  init(row: SettingsRowData, compact: Bool, send: @escaping ([String: Any]) -> Void) {
    self.row = row
    self.compact = compact
    self.send = send
    _text = State(initialValue: row.value ?? "")
  }

  var body: some View {
    if row.multiline == true {
      VStack(alignment: .leading, spacing: 6) {
        if let label = row.label, !label.isEmpty { Text(label).foregroundStyle(.secondary) }
        TextEditor(text: $text)
          .font(.body.monospaced())
          .scrollContentBackground(.hidden)
          .frame(minHeight: 180)
          .focused($focused)
          .onChange(of: text) { _, next in
            if next != row.value { send(["what": "change", "id": row.id, "value": next]) }
          }
          .onChange(of: row.value) { _, next in
            if let next, next != text, !focused { text = next }
          }
          .onAppear { if row.autoFocus == true { focused = true } }
      }
    } else if row.grows == true, !compact, row.submits != true {
      // Words that run to several lines read from the leading edge, under
      // their label: beside it, a form sets them against the trailing edge.
      VStack(alignment: .leading, spacing: 4) {
        Text(row.label ?? "")
        field.multilineTextAlignment(.leading)
      }
    } else {
      field
    }
  }

  private var field: some View {
    // No label of its own when it has the row, or stands under its label.
    let whole = compact || row.submits == true || row.grows == true
    return TextField(whole ? "" : (row.label ?? ""), text: $text, prompt: Text(row.placeholder ?? (compact || row.submits == true ? (row.label ?? "") : "")), axis: row.grows == true ? .vertical : .horizontal)
      .labelsHidden(whole)
      .focused($focused)
      .onChange(of: text) { _, next in
        if next != row.value { send(["what": "change", "id": row.id, "value": next]) }
      }
      // The app's value wins when it isn't what's being typed: a field
      // emptied after its text was added to a list, say.
      .onChange(of: row.value) { _, next in
        if let next, next != text, !focused || next.isEmpty { text = next }
      }
      .onSubmit {
        if row.submits == true { send(["what": "submit", "id": row.id, "value": text]) }
      }
      .onAppear { if row.autoFocus == true { focused = true } }
  }
}

private extension View {
  @ViewBuilder func labelsHidden(_ hidden: Bool) -> some View {
    if hidden { self.labelsHidden() } else { self }
  }
}

private struct ChoiceRow: View {
  let row: SettingsRowData
  let compact: Bool
  let send: ([String: Any]) -> Void

  var body: some View {
    let selection = Binding<String>(
      get: { row.value ?? "" },
      set: { next in if next != row.value { send(["what": "change", "id": row.id, "value": next]) } }
    )
    let options = row.options ?? []
    let room = ChoiceLook.room(options.map(\.look))
    WithPictures(urls: options.compactMap(\.look.picture)) { pictures in
      let picker = Picker(row.label ?? "", selection: selection) {
        ForEach(options, id: \.value) { option in
          ChoiceName(option.label, look: option.look, room: room, pictures: pictures).tag(option.value).selectionDisabled(option.disabled == true)
        }
      }
      switch row.style {
      case "inline": picker.pickerStyle(.inline).labelsHidden()
      case "segmented": picker.pickerStyle(.segmented).labelsHidden()
      default: picker.pickerStyle(.menu).labelsHidden(compact)
      }
    }
  }
}

/// A small disc of a person's colour with their initials, or a figure on grey. Not read out: the row's label is.
private struct Swatch: View {
  let swatch: SettingsSwatchData

  var body: some View {
    let initials = swatch.initials
    Circle()
      .fill(Color(nsColor: ChoiceColour.of(initials == nil ? "gray" : swatch.color ?? "gray")).gradient)
      .frame(width: 24, height: 24)
      .overlay {
        if let initials {
          Text(initials).font(.system(size: 10, weight: .semibold)).foregroundStyle(.white)
        } else {
          Image(systemName: swatch.kind == "group" ? "person.2.fill" : "person.fill").font(.system(size: 10)).foregroundStyle(.white)
        }
      }
      .accessibilityHidden(true)
  }
}

private struct RowView: View {
  let row: SettingsRowData
  var compact = false
  let send: ([String: Any]) -> Void

  /// The row's label, and its value under it.
  private var words: some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(row.label ?? "").foregroundStyle(.primary)
      if let value = row.value, !value.isEmpty { Text(value).font(.caption).foregroundStyle(.secondary) }
    }
  }

  var body: some View {
    switch row.kind {
    case "text":
      TextRow(row: row, compact: compact, send: send)
    case "choice":
      ChoiceRow(row: row, compact: compact, send: send)
    case "info":
      if let actions = row.actions {
        // Its buttons at the row's end, as System Settings has them, and its
        // value under its label (a row that may have none keeps that layout).
        LabeledContent {
          HStack(spacing: 6) {
            ForEach(actions) { action in RowView(row: action, send: send) }
          }
          .fixedSize()
        } label: {
          Text(row.label ?? "")
          if let value = row.value { Text(value) }
        }
      } else {
        LabeledContent(row.label ?? "", value: row.value ?? "")
      }
    case "toggle":
      let isOn = Binding(
        get: { row.on == true },
        set: { (next: Bool) in if next != (row.on == true) { send(["what": "toggle", "id": row.id, "value": next]) } }
      )
      if let actions = row.actions, !actions.isEmpty {
        // Its buttons before its switch, as an info row has them at its end.
        LabeledContent {
          HStack(spacing: 8) {
            ForEach(actions) { action in RowView(row: action, send: send) }
            // The form's own switch: inside a row's content the system would draw a checkbox.
            Toggle(row.label ?? "", isOn: isOn).labelsHidden().toggleStyle(.switch).controlSize(.mini)
          }
          .fixedSize()
        } label: {
          Text(row.label ?? "")
          if let value = row.value { Text(value) }
        }
      } else {
        Toggle(isOn: isOn) {
          if let swatch = row.swatch {
            HStack(spacing: 8) {
              Swatch(swatch: swatch)
              words
            }
          } else {
            // A second Text is the system's line under a label.
            Text(row.label ?? "")
            if let value = row.value, !value.isEmpty { Text(value) }
          }
        }
        .disabled(row.disabled == true)
      }
    case "action":
      Button(role: row.role == "destructive" ? .destructive : nil) {
        send(["what": "press", "id": row.id])
      } label: {
        if row.role == "add" {
          Label(row.label ?? "", systemImage: "plus")
        } else {
          Text(row.label ?? "")
        }
      }
      .disabled(row.disabled == true)
    case "link":
      // A row that opens a page of its own: its label, its value under it, and a chevron, as System Settings has.
      Button {
        send(["what": "press", "id": row.id])
      } label: {
        HStack {
          // The way back to the page before: its chevron is in front and points there.
          if row.id == "back" { Image(systemName: "chevron.left").font(.caption.weight(.semibold)).foregroundStyle(.secondary) }
          if let swatch = row.swatch { Swatch(swatch: swatch) }
          words
          Spacer(minLength: 8)
          if let detail = row.detail, !detail.isEmpty { Text(detail).foregroundStyle(.secondary) }
          if row.id != "back" { Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.tertiary) }
        }
        .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .disabled(row.disabled == true)
    case "qr":
      QRRow(row: row, send: send)
    default:
      EmptyView()
    }
  }
}

/// A link as a code for someone with you to scan, dark on light or light on
/// dark with the appearance, its clear border in its own ground. A right-click
/// offers to copy it: `copy-qr`, with the `code` and which `look` ("light" or
/// "dark"), for the host to put on the pasteboard.
private struct QRRow: View {
  let row: SettingsRowData
  let send: ([String: Any]) -> Void
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    if let code = row.value, let image = QRImage.of(code) {
      let dark = scheme == .dark
      HStack {
        Spacer()
        Image(nsImage: image)
          .interpolation(.none)
          .resizable()
          .frame(width: 220, height: 220)
          .padding(20)
          .background(Color.white)
          .modifier(Inverted(on: dark))
          .clipShape(RoundedRectangle(cornerRadius: 8))
          .contextMenu {
            Button("Copy QR Code", systemImage: "qrcode") { copy(code, "light") }
            Button("Copy Dark QR Code", systemImage: "moon") { copy(code, "dark") }
          }
          .accessibilityLabel(row.label ?? "QR code")
        Spacer()
      }
    }
  }

  private func copy(_ code: String, _ look: String) {
    send(["what": "copy-qr", "id": row.id, "code": code, "look": look])
  }

  private struct Inverted: ViewModifier {
    let on: Bool
    func body(content: Content) -> some View {
      if on { content.colorInvert() } else { content }
    }
  }
}

/// A string as a QR code, at one pixel a module: drawn larger without smoothing.
private enum QRImage {
  static func of(_ text: String) -> NSImage? {
    guard !text.isEmpty else { return nil }
    let filter = CIFilter.qrCodeGenerator()
    filter.message = Data(text.utf8)
    filter.correctionLevel = "M"
    guard let output = filter.outputImage,
          let cg = CIContext().createCGImage(output, from: output.extent) else { return nil }
    return NSImage(cgImage: cg, size: output.extent.size)
  }
}

public struct TableSettingsFormView: View {
  @ObservedObject var model: TableSettingsFormModel
  /// Its sections' margin from the sides. A grouped form in an inspector
  /// item has none of its own; the demo's pane gives its own.
  let sideMargin: CGFloat

  public init(model: TableSettingsFormModel, sideMargin: CGFloat = 0) {
    self.model = model
    self.sideMargin = sideMargin
  }

  public var body: some View {
    if let data = model.data {
      VStack(spacing: 0) {
        Form {
          // What the settings are of, at the head of the form and scrolling with it.
          if !data.title.isEmpty {
            Section {} header: {
              Text(data.title).font(.headline).foregroundStyle(.primary).textCase(nil)
            }
          }
          ForEach(data.sections) { section in
            Section {
              let listed = section.rows.filter { $0.kind == "compound" }
              ForEach(Array(listed.enumerated()), id: \.element.id) { index, row in
                let parts = row.parts ?? []
                // Two controls share a line with the row's menu; a third
                // (a filter's value) has the line under them to itself.
                VStack(alignment: .leading, spacing: 6) {
                  HStack(spacing: 6) {
                    ForEach(parts.prefix(2)) { part in
                      RowView(row: part, compact: true, send: model.send)
                    }
                    Spacer(minLength: 0)
                    if section.removable || section.movable {
                      Menu {
                        if section.movable {
                          Button(data.moveUpLabel) { model.send(["what": "move", "section": section.id, "from": index, "to": index - 1]) }
                            .disabled(index == 0)
                          Button(data.moveDownLabel) { model.send(["what": "move", "section": section.id, "from": index, "to": index + 1]) }
                            .disabled(index == listed.count - 1)
                        }
                        if section.removable {
                          Button(data.removeLabel, role: .destructive) { model.send(["what": "remove", "section": section.id, "index": index]) }
                        }
                      } label: {
                        Image(systemName: "ellipsis.circle")
                      }
                      .menuStyle(.borderlessButton)
                      .menuIndicator(.hidden)
                      .fixedSize()
                    }
                  }
                  if parts.count > 2 {
                    HStack(spacing: 6) {
                      ForEach(parts.dropFirst(2)) { part in
                        RowView(row: part, compact: true, send: model.send)
                      }
                    }
                  }
                }
              }
              ForEach(section.rows.filter { $0.kind != "compound" }) { row in
                RowView(row: row, send: model.send)
                  .padding(.leading, row.under == true ? 16 : 0)
              }
            } header: {
              if let title = section.title { Text(title) }
            } footer: {
              if let footer = section.footer { Text(footer) }
            }
          }
        }
        .formStyle(.grouped)
        .animation(.default, value: data.sections.flatMap { $0.rows.filter { $0.under == true }.map(\.id) })
        .contentMargins(.horizontal, sideMargin, for: .scrollContent)
        // On the pane's own material, not a second background.
        .scrollContentBackground(.hidden)
        .clipped()

        // Settings change as they're made; Cancel puts back what changed since they opened.
        if data.cancel != nil || data.confirm != nil {
          HStack {
            Spacer()
            if let cancel = data.cancel {
              Button(cancel) { model.send(["what": "cancel"]) }.keyboardShortcut(.cancelAction)
            }
            if let confirm = data.confirm {
              Button(confirm) { model.send(["what": "confirm"]) }
                .keyboardShortcut(.defaultAction)
                .disabled(data.confirmDisabled == true)
            }
          }
          .padding(.horizontal, 20)
          .padding(.vertical, 12)
        }
      }
      // A different form starts afresh.
      .id(data.key)
    }
  }
}
