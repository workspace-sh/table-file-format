// A .table form view as the Mac's own grouped form, the way System Settings
// asks for things: each question a section, its words above, its control in
// the row, and its help and what's wrong with it below. React describes what
// to show (table-ui's formPicture, as JSON) and hears what's done as actions;
// nothing about filling a form in is decided here. System colours only.

import AppKit
import SwiftUI

// MARK: - The picture (table-ui's formPicture.ts)

struct FormPicture: Decodable {
  struct Consent: Decodable { let paragraphs: [String]; let on: Bool; let wrong: String? }
  struct Send: Decodable {
    let label: String
    let sending: Bool
    let enabled: Bool
    let summary: String?
    let failure: String?
    /// Why it can't be sent from here at all: the table can only be viewed here.
    let why: String?
  }
  struct Sent: Decodable { let paragraphs: [String]; let another: String? }
  struct Focus: Decodable, Equatable { let at: String; let n: Int }

  let title: String
  let description: [String]?
  let preview: String?
  let message: String?
  let note: String?
  let sections: [Section]
  let consent: Consent?
  let send: Send?
  let sent: Sent?
  let focus: Focus?
  /// A row above the form, which may open something.
  struct Lead: Decodable { let label: String; let value: String; let opens: Bool }
  let lead: Lead?
  /// Rows under the questions, each something to do.
  struct Tail: Decodable { let label: String; let destructive: Bool }
  let tail: [Tail]?

  struct Section: Decodable, Identifiable {
    struct Room: Decodable { let text: String; let over: Bool }
    let id: String
    let header: String?
    let rows: [Row]
    let help: String?
    let room: Room?
    let wrong: String?
  }

  struct Option: Decodable { let value: String; let label: String; let on: Bool? }

  indirect enum Row: Decodable {
    case text(Text)
    case toggle(at: String, label: String, on: Bool)
    case options(at: String, many: Bool, options: [Option], clear: String?)
    case menu(at: String, label: String, value: String, options: [Option], part: String?)
    case date(at: String, label: String, mode: String, draft: String, clear: String?)
    case pair(Row, Row)
    case note(String)

    struct Text: Decodable {
      let at: String
      let key: String
      let seed: String
      let placeholder: String
      let keyboard: String
      let capitalize: String
      let autocorrect: Bool
      let content: String?
      let several: Bool
      let maxLength: Int?
      let returns: String?
      let label: String?
      /// The field a form opens in: it takes the keyboard as it appears.
      let autoFocus: Bool?
    }

    private enum Keys: String, CodingKey { case kind, at, label, on, many, options, clear, value, part, mode, draft, parts, text }

    init(from decoder: Decoder) throws {
      let c = try decoder.container(keyedBy: Keys.self)
      switch try c.decode(String.self, forKey: .kind) {
      case "text": self = .text(try Text(from: decoder))
      case "toggle": self = .toggle(at: try c.decode(String.self, forKey: .at), label: try c.decode(String.self, forKey: .label), on: try c.decode(Bool.self, forKey: .on))
      case "options":
        self = .options(at: try c.decode(String.self, forKey: .at), many: try c.decode(Bool.self, forKey: .many), options: try c.decode([Option].self, forKey: .options), clear: try c.decodeIfPresent(String.self, forKey: .clear))
      case "menu":
        self = .menu(
          at: try c.decode(String.self, forKey: .at), label: try c.decode(String.self, forKey: .label), value: try c.decode(String.self, forKey: .value),
          options: try c.decode([Option].self, forKey: .options), part: try c.decodeIfPresent(String.self, forKey: .part))
      case "date":
        self = .date(at: try c.decode(String.self, forKey: .at), label: try c.decode(String.self, forKey: .label), mode: try c.decode(String.self, forKey: .mode), draft: try c.decode(String.self, forKey: .draft), clear: try c.decodeIfPresent(String.self, forKey: .clear))
      case "pair":
        let parts = try c.decode([Row].self, forKey: .parts)
        self = .pair(parts[0], parts[1])
      default: self = .note(try c.decodeIfPresent(String.self, forKey: .text) ?? "")
      }
    }
  }
}

// MARK: - The model React talks to

final class FormModel: ObservableObject {
  @Published var picture: FormPicture?
  /// In a page that scrolls (a document's scroll view): the form doesn't scroll itself, and is as tall as what it holds.
  @Published var paged = false
  var act: ([String: Any]) -> Void = { _ in }
  /// How tall the form's content is, for a host that sizes it to fit.
  var heightChanged: (CGFloat) -> Void = { _ in }
}

// MARK: - The form

/// Which question's text field has the keyboard: its question's name.
private struct FieldFocus: Hashable { let at: String }

struct TableFormContent: View {
  @ObservedObject var model: FormModel
  @FocusState private var focused: FieldFocus?

  var body: some View {
    if let picture = model.picture {
      Form {
        if let lead = picture.lead {
          SwiftUI.Section {
            Button { model.act(["type": "lead"]) } label: {
              HStack {
                SwiftUI.Text(lead.label)
                Spacer()
                SwiftUI.Text(lead.value).foregroundStyle(.secondary)
                if lead.opens { Image(systemName: "chevron.right").foregroundStyle(.tertiary) }
              }
              .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(!lead.opens)
          }
        }
        SwiftUI.Section {
          // Nothing where it has neither (a new event's sheet has its own title): an empty row is an empty box.
          if !picture.title.isEmpty || picture.description != nil {
            VStack(alignment: .leading, spacing: 8) {
              if !picture.title.isEmpty { SwiftUI.Text(picture.title).font(.title.bold()) }
              if let description = picture.description { Paragraphs(paragraphs: description, quiet: true) }
            }
          }
        } footer: {
          VStack(alignment: .leading, spacing: 6) {
            if let preview = picture.preview { SwiftUI.Text(preview) }
            if let note = picture.note, picture.sent == nil, picture.message == nil { SwiftUI.Text(note) }
          }
        }
        content(picture)
        if let tail = picture.tail {
          SwiftUI.Section {
            ForEach(Array(tail.enumerated()), id: \.offset) { n, item in
              Button(item.label, role: item.destructive ? .destructive : nil) { model.act(["type": "tail", "n": n]) }
                .buttonStyle(.plain)
                .foregroundStyle(item.destructive ? AnyShapeStyle(.red) : AnyShapeStyle(.tint))
            }
          }
        }
      }
      .formStyle(.grouped)
      // In a page that scrolls, the page does the scrolling, and the form tells React how tall it is,
      // since React sizes it: a view that fills (flex 1) in a scroll view's content is no height at all.
      .scrollDisabled(model.paged)
      .onScrollGeometryChange(for: CGFloat.self, of: { $0.contentSize.height }) { _, height in
        model.heightChanged(height)
      }
      .onChange(of: picture.focus) { _, focus in
        if let focus { focused = FieldFocus(at: focus.at) }
      }
    }
  }

  @ViewBuilder private func content(_ picture: FormPicture) -> some View {
    if let sent = picture.sent {
      SwiftUI.Section {
        HStack(alignment: .top, spacing: 12) {
          Image(systemName: "checkmark.circle.fill").font(.title).foregroundStyle(.green)
          Paragraphs(paragraphs: sent.paragraphs, quiet: false)
        }
        if let another = sent.another { Button(another) { model.act(["type": "another"]) } }
      }
    } else if let message = picture.message {
      SwiftUI.Section { SwiftUI.Text(message).foregroundStyle(.secondary) }
    } else {
      ForEach(picture.sections) { section in
        SwiftUI.Section {
          ForEach(Array(section.rows.enumerated()), id: \.offset) { _, row in RowView(row: row, act: model.act, focused: $focused) }
        } header: {
          if let header = section.header { SwiftUI.Text(header) }
        } footer: {
          VStack(alignment: .leading, spacing: 4) {
            if let help = section.help { SwiftUI.Text(help).foregroundStyle(.secondary) }
            if let room = section.room { SwiftUI.Text(room.text).foregroundStyle(room.over ? AnyShapeStyle(.red) : AnyShapeStyle(.secondary)) }
            if let wrong = section.wrong { Wrong(text: wrong) }
          }
        }
      }
      if let consent = picture.consent {
        SwiftUI.Section {
          Toggle(isOn: Binding(get: { consent.on }, set: { model.act(["type": "consent", "on": $0]) })) {
            Paragraphs(paragraphs: consent.paragraphs, quiet: false)
          }
        } footer: {
          if let wrong = consent.wrong { Wrong(text: wrong) }
        }
      }
      if let send = picture.send {
        SwiftUI.Section {
          HStack {
            Spacer()
            if send.sending { ProgressView().controlSize(.small) }
            Button(send.label) { model.act(["type": "send"]) }
              .buttonStyle(.borderedProminent)
              .keyboardShortcut(.defaultAction)
              .disabled(!send.enabled)
          }
        } footer: {
          if let summary = send.summary { Wrong(text: summary) } else if let failure = send.failure { Wrong(text: failure) } else if let why = send.why { SwiftUI.Text(why) }
        }
      }
    }
  }
}

private struct Paragraphs: View {
  let paragraphs: [String]
  let quiet: Bool
  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      ForEach(Array(paragraphs.enumerated()), id: \.offset) { _, p in
        // Inline markdown, as the iPhone's Text draws it: bold, italics, links.
        SwiftUI.Text(LocalizedStringKey(p)).foregroundStyle(quiet ? AnyShapeStyle(.secondary) : AnyShapeStyle(.primary))
      }
    }
  }
}

private struct Wrong: View {
  let text: String
  var body: some View {
    Label { SwiftUI.Text(text) } icon: { Image(systemName: "exclamationmark.circle.fill") }.foregroundStyle(.red)
  }
}

private struct RowView: View {
  let row: FormPicture.Row
  let act: ([String: Any]) -> Void
  var focused: FocusState<FieldFocus?>.Binding

  var body: some View {
    switch row {
    case .note(let text):
      SwiftUI.Text(text).foregroundStyle(.secondary)
    case .toggle(let at, let label, let on):
      Toggle(label, isOn: Binding(get: { on }, set: { act(["type": "toggle", "at": at, "on": $0]) }))
    case .options(let at, let many, let options, let clear):
      if many {
        ForEach(options, id: \.value) { o in
          Toggle(o.label, isOn: Binding(get: { o.on ?? false }, set: { _ in act(["type": "choose", "at": at, "value": o.value]) }))
            .toggleStyle(.checkbox)
        }
      } else {
        Picker(selection: Binding(get: { options.first { $0.on == true }?.value ?? "" }, set: { act(["type": "choose", "at": at, "value": $0]) })) {
          ForEach(options, id: \.value) { o in SwiftUI.Text(o.label).tag(o.value) }
        } label: {
          EmptyView()
        }
        .pickerStyle(.radioGroup)
        .labelsHidden()
        if let clear { Button(clear) { act(["type": "clear", "at": at]) }.buttonStyle(.link) }
      }
    case .menu(let at, let label, let value, let options, let part):
      Picker(label, selection: Binding(get: { value }, set: { v in
        var a: [String: Any] = ["type": "menu", "at": at, "value": v]
        if let part { a["part"] = part }
        act(a)
      })) {
        ForEach(options, id: \.value) { o in SwiftUI.Text(o.label).tag(o.value) }
      }
      .pickerStyle(.menu)
      .labelsHidden(part != nil)
    case .date(let at, let label, let mode, let draft, let clear):
      if let when = dateOf(mode: mode, draft: draft) {
        HStack(spacing: 8) {
          DatePicker(label, selection: Binding(get: { when }, set: { act(["type": "date", "at": at, "draft": draftOf(mode: mode, date: $0)]) }), displayedComponents: components(mode))
          if let clear { Button(clear) { act(["type": "clear", "at": at]) }.buttonStyle(.link) }
        }
      }
    case .pair(let first, let second):
      HStack(spacing: 12) {
        RowView(row: first, act: act, focused: focused)
        RowView(row: second, act: act, focused: focused)
      }
    case .text(let text):
      Typed(row: text, act: act, focused: focused).id(text.key)
    }
  }
}

private extension View {
  @ViewBuilder func labelsHidden(_ hidden: Bool) -> some View {
    if hidden { labelsHidden() } else { self }
  }
}

/// A text field holding its own text, seeded once: React hears each change.
private struct Typed: View {
  let row: FormPicture.Row.Text
  let act: ([String: Any]) -> Void
  var focused: FocusState<FieldFocus?>.Binding
  @State private var text: String

  init(row: FormPicture.Row.Text, act: @escaping ([String: Any]) -> Void, focused: FocusState<FieldFocus?>.Binding) {
    self.row = row
    self.act = act
    self.focused = focused
    _text = State(initialValue: row.seed)
  }

  var body: some View {
    let part = row.label != nil
    let field = TextField(row.label ?? row.placeholder, text: $text, prompt: SwiftUI.Text(row.placeholder), axis: row.several ? .vertical : .horizontal)
      .lineLimit(row.several ? 3...8 : 1...1)
      .labelsHidden()
      .autocorrectionDisabled(!row.autocorrect)
      .textContentType(contentType(row.content))
      .focused(focused, equals: FieldFocus(at: row.at))
      .onAppear {
        // Once it's in the window: a field that isn't yet can't take the keyboard.
        if row.autoFocus == true { DispatchQueue.main.async { focused.wrappedValue = FieldFocus(at: row.at) } }
      }
      .onChange(of: text) { _, now in
        var t = now
        if let most = row.maxLength, t.count > most { t = String(t.prefix(most)); text = t }
        act(["type": part ? "part" : "text", "at": row.at, "text": t])
      }
      .onChange(of: focused.wrappedValue) { was, now in
        let mine = FieldFocus(at: row.at)
        if now == mine, was != mine { act(["type": "focus", "at": row.at, "focused": true]) }
        if was == mine, now != mine { act(["type": "focus", "at": row.at, "focused": false]) }
      }
    if row.returns != nil {
      field.onSubmit { act(["type": "return", "at": row.at]) }
    } else {
      field
    }
  }
}

private func contentType(_ content: String?) -> NSTextContentType? {
  switch content {
  case "username": return .username
  case "emailAddress", "name", "givenName", "familyName", "middleName", "nickname", "namePrefix", "nameSuffix", "organizationName", "jobTitle",
    "fullStreetAddress", "streetAddressLine1", "streetAddressLine2", "addressCity", "addressState", "postalCode", "countryName", "telephoneNumber", "URL", "birthdate":
    return NSTextContentType(rawValue: content!)
  default: return nil
  }
}

private func components(_ mode: String) -> DatePickerComponents {
  switch mode {
  case "time": return [.hourAndMinute]
  case "datetime": return [.date, .hourAndMinute]
  default: return [.date]
  }
}

/// A date question's draft as the web's inputs write it, in local time: `2027-03-04`, `2027-03-04T19:30`, `19:30`.
private func draftOf(mode: String, date: Date) -> String {
  let c = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: date)
  let day = String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 1, c.day ?? 1)
  let time = String(format: "%02d:%02d", c.hour ?? 0, c.minute ?? 0)
  switch mode {
  case "time": return time
  case "datetime": return "\(day)T\(time)"
  default: return day
  }
}

private func dateOf(mode: String, draft: String) -> Date? {
  var c = Calendar.current.dateComponents([.year, .month, .day], from: Date())
  let parts = draft.split(separator: "T", omittingEmptySubsequences: false).map(String.init)
  let day = mode == "time" ? nil : parts.first
  let time = mode == "time" ? parts.first : (parts.count > 1 ? parts[1] : nil)
  if let day {
    let d = day.split(separator: "-").compactMap { Int($0) }
    guard d.count == 3 else { return nil }
    c.year = d[0]; c.month = d[1]; c.day = d[2]
  }
  if let time {
    let t = time.split(separator: ":").compactMap { Int($0) }
    guard t.count == 2 else { return nil }
    c.hour = t[0]; c.minute = t[1]
  } else {
    c.hour = 0; c.minute = 0
  }
  return Calendar.current.date(from: c)
}

// MARK: - The view React draws

@objc(TableFormView)
public final class TableFormView: NSView {
  private let model = FormModel()

  /// What to show: table-ui's formPicture, as JSON.
  @objc public var picture: String = "" {
    didSet {
      guard picture != oldValue, let data = picture.data(using: .utf8) else { return }
      model.picture = try? JSONDecoder().decode(FormPicture.self, from: data)
    }
  }

  /// What's done in it: an action, as formPicture's PictureAction.
  @objc public var onAction: (([AnyHashable: Any]?) -> Void)?

  /// In a page that scrolls: the form is as tall as its content, which `onContentHeight` says.
  @objc public var paged: Bool = false {
    didSet { model.paged = paged }
  }

  /// The form's content height, in points, each time it changes.
  @objc public var onContentHeight: (([AnyHashable: Any]?) -> Void)?
  private var lastHeight: CGFloat = -1

  public override init(frame: NSRect) {
    super.init(frame: frame)
    model.act = { [weak self] action in self?.onAction?(["action": action]) }
    model.heightChanged = { [weak self] height in
      guard let self, abs(height - self.lastHeight) >= 0.5 else { return }
      self.lastHeight = height
      self.onContentHeight?(["height": height])
    }
    let host = NSHostingView(rootView: TableFormContent(model: model))
    host.sizingOptions = []
    host.frame = bounds
    host.autoresizingMask = [.width, .height]
    addSubview(host)
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }
}
