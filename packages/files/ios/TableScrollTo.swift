// Scrolling a SwiftUI form to one of its questions, as an Expo UI modifier
// ("tableScrollTo", registered by TableFilesModule).
//
// A form view's Send goes to the first question with a problem
// (TableForm.ios.tsx). SwiftUI's Form only makes the rows near the screen,
// so a question scrolled out of sight has no text field to focus, and Expo
// UI's own scrollPosition doesn't move a Form. A ScrollViewReader does: it
// scrolls a Form to any view given an id (Expo UI's `id` modifier), made or
// not. Asked again by a new `n`, so going to the same question twice moves
// there twice.

import ExpoModulesCore
import ExpoUI
import SwiftUI

internal struct TableScrollToModifier: ViewModifier, Record {
  /// The id of the view to bring into sight; empty is nowhere.
  @Field var target: String = ""
  /// Counts the asks: each new one scrolls, even to the same target.
  @Field var n: Int = 0

  func body(content: Content) -> some View {
    ScrollViewReader { proxy in
      content.onChange(of: n) { _, _ in
        guard !target.isEmpty else { return }
        // Clear of the bar over the form's top, and of the keyboard that focusing it brings up.
        withAnimation { proxy.scrollTo(target, anchor: UnitPoint(x: 0.5, y: 0.25)) }
      }
    }
  }
}

internal func registerTableScrollTo() {
  ViewModifierRegistry.register("tableScrollTo") { params, appContext, _ in
    try TableScrollToModifier(from: params, appContext: appContext)
  }
}
