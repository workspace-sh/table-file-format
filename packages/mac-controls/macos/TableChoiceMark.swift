// What's before a choice's name, wherever the Mac's own controls draw one: its
// picture, or else its icon, or else the dot of its colour (the .table
// library's ChoiceMark). In a tag, whose ground is the colour, it has no dot.

import AppKit
import ImageIO
import SwiftUI

/// What a choice looks like, as src/marks.ts says it.
struct ChoiceLook: Equatable {
  /// EnumColor.
  var color: String?
  /// Its icon: an SF Symbol's name, or an emoji.
  var symbol: String?
  var emoji: String?
  var picture: URL?

  var hasIcon: Bool { symbol != nil || emoji != nil }

  /// The room each of `looks` keeps before its name, so the names start in line: nil when none has anything.
  static func room(_ looks: [ChoiceLook]) -> CGFloat? {
    if looks.contains(where: { $0.picture != nil || $0.hasIcon }) { return 18 }
    return looks.contains { $0.color != nil } ? 12 : nil
  }
}

/// A choice's mark in a square `side` a side: nothing in it where it has none. Not read out: the name beside it is.
struct ChoiceMark: View {
  let look: ChoiceLook
  let side: CGFloat
  /// The tag's text's colour, in a tag; its choice's own, or a quiet one, elsewhere.
  var ink: Color? = nil

  var body: some View {
    ZStack {
      // Its room, whatever there is to put in it.
      Color.clear
      if let picture = look.picture {
        SmallPictureView(url: picture, side: side) { icon }
      } else {
        icon
      }
    }
    .frame(width: side, height: side)
    .accessibilityHidden(true)
  }

  @ViewBuilder private var icon: some View {
    if let symbol = look.symbol {
      Image(systemName: symbol)
        .resizable()
        .aspectRatio(contentMode: .fit)
        .fontWeight(.medium)
        .frame(width: side * 0.86, height: side * 0.86)
        .foregroundStyle(ink ?? look.color.map { Color(nsColor: ChoiceColour.of($0)) } ?? .secondary)
    } else if let emoji = look.emoji {
      Text(emoji).font(.system(size: side * 0.8)).fixedSize()
    } else if ink == nil, let color = look.color {
      Image(nsImage: ChoiceColour.dot(color))
    }
  }
}

/// A picture filling its square, cropped to its middle. Its place is empty until it's read: once its line has been on
/// screen, away from the main thread, and no larger than it's drawn. One that can't be read is `otherwise`.
private struct SmallPictureView<Otherwise: View>: View {
  let url: URL
  let side: CGFloat
  @ViewBuilder let otherwise: () -> Otherwise
  @State private var seen = false
  @State private var image: NSImage?
  @State private var failed = false

  var body: some View {
    Color.clear
      .frame(width: side, height: side)
      .overlay {
        if let image { Image(nsImage: image).resizable().aspectRatio(contentMode: .fill) } else if failed { otherwise() }
      }
      .clipShape(RoundedRectangle(cornerRadius: image == nil ? 0 : side * 0.22))
      .onScrollVisibilityChange(threshold: 0.01) { if $0 { seen = true } }
      .task(id: seen) {
        guard seen, image == nil else { return }
        image = await SmallPicture.read(url, side: side)
        failed = image == nil
      }
  }
}

/// `content` with the pictures at `urls` as they're read, for a menu, whose lines can't read their own.
struct WithPictures<Content: View>: View {
  let urls: [URL]
  @ViewBuilder let content: ([URL: NSImage]) -> Content
  @State private var read: [URL: NSImage] = [:]

  var body: some View {
    content(read)
      .task(id: urls) {
        for url in urls where read[url] == nil {
          if let image = await SmallPicture.read(url, side: 18) { read[url] = image }
        }
      }
  }
}

enum SmallPicture {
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

/// The table's choice colours (EnumColor) as the system's, and a choice's mark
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

  static func dot(_ name: String?) -> NSImage { mark(ChoiceLook(color: name), side: 12) }

  /// Drawn as it's shown, so it follows light and dark. Not a template: a menu would fill that with its text's colour.
  /// A choice with nothing to draw has the room, with nothing in it. `picture`: its picture, once it's read.
  static func mark(_ look: ChoiceLook, side: CGFloat, picture: NSImage? = nil) -> NSImage {
    let image = NSImage(size: NSSize(width: side, height: side), flipped: false) { rect in
      if let picture, picture.size.width > 0, picture.size.height > 0 {
        NSBezierPath(roundedRect: rect, xRadius: 4, yRadius: 4).addClip()
        let scale = max(side / picture.size.width, side / picture.size.height)
        let size = NSSize(width: picture.size.width * scale, height: picture.size.height * scale)
        picture.draw(in: NSRect(x: rect.midX - size.width / 2, y: rect.midY - size.height / 2, width: size.width, height: size.height))
      } else if let symbol = look.symbol {
        let color = look.color.map(of) ?? .labelColor
        let config = NSImage.SymbolConfiguration(pointSize: side, weight: .medium).applying(.init(paletteColors: [color]))
        guard let drawn = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)?.withSymbolConfiguration(config) else { return true }
        let scale = min(side * 0.9 / drawn.size.width, side * 0.9 / drawn.size.height)
        let size = NSSize(width: drawn.size.width * scale, height: drawn.size.height * scale)
        drawn.draw(in: NSRect(x: rect.midX - size.width / 2, y: rect.midY - size.height / 2, width: size.width, height: size.height))
      } else if let emoji = look.emoji {
        let text = NSAttributedString(string: emoji, attributes: [.font: NSFont.systemFont(ofSize: side * 0.78)])
        let size = text.size()
        text.draw(at: NSPoint(x: rect.midX - size.width / 2, y: rect.midY - size.height / 2))
      } else if let color = look.color {
        of(color).setFill()
        NSBezierPath(ovalIn: NSRect(x: rect.midX - 6, y: rect.midY - 6, width: 12, height: 12)).fill()
      }
      return true
    }
    image.isTemplate = false
    return image
  }
}

/// A choice by its name in a system menu or a form's list, its mark before it. Where any of a list's choices has one
/// (`room`, ChoiceLook.room), the rest keep its place, so the names start in line. Only the name is read out.
struct ChoiceName: View {
  let label: String
  let look: ChoiceLook
  let room: CGFloat?
  let pictures: [URL: NSImage]

  init(_ label: String, look: ChoiceLook, room: CGFloat?, pictures: [URL: NSImage] = [:]) {
    self.label = label
    self.look = look
    self.room = room
    self.pictures = pictures
  }

  var body: some View {
    if let room {
      Label { Text(label) } icon: { Image(nsImage: ChoiceColour.mark(look, side: room, picture: look.picture.flatMap { pictures[$0] })).accessibilityHidden(true) }
        .labelStyle(.titleAndIcon)
    } else {
      Text(label)
    }
  }
}
