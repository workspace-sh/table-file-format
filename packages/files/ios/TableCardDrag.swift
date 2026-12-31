// A card dragged as the system drags things (UIDragInteraction): a hold lifts
// it, and moving then drags it. UIKit pairs that with a context menu on the
// same view: held still the menu opens, and moved after that the menu goes
// and the card is dragged. On the same view, not one around it: there the
// moving finger chose from the menu instead. A gesture of our own took the
// hold for itself, so the menu came or not by chance (#1128).
//
// The drag stays in this app and carries nothing: where it goes is said to
// JavaScript in the window's points, and what a drop there does is decided
// there. UIKit draws the card under the finger. A drop is taken anywhere in
// the window while the drag lasts, or UIKit would fly the card back home first.

import ExpoModulesCore
import UIKit

final class TableCardDragView: ExpoView, UIDragInteractionDelegate, UIDropInteractionDelegate {
  let onCardDragStart = EventDispatcher()
  let onCardDragMove = EventDispatcher()
  /// `dropped`: let go somewhere; otherwise the system took the drag back, and nothing moves.
  let onCardDragEnd = EventDispatcher()

  /// Whether the card can be dragged: a hold is only the menu's otherwise.
  var draggable = true {
    didSet { drag.isEnabled = draggable }
  }

  private lazy var drag: UIDragInteraction = {
    let drag = UIDragInteraction(delegate: self)
    // Off on an iPhone unless it's asked for.
    drag.isEnabled = true
    return drag
  }()
  /// The window's top view, taking drops while a drag of this card lasts.
  private var dropping: (view: UIView, interaction: UIDropInteraction)?
  private var dragging = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addInteraction(drag)
  }

  /// A touch is coming: the drag goes on the view with the card's menu, wherever that is by now
  /// (its row may have been drawn again), before UIKit asks which gestures the touch is for.
  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    let hit = super.hitTest(point, with: event)
    guard hit != nil, !dragging else { return hit }
    var holder: UIView = self
    var view = hit
    while let at = view, at !== self {
      if at.interactions.contains(where: { $0 is UIContextMenuInteraction }) { holder = at }
      view = at.superview
    }
    if drag.view !== holder {
      drag.view?.removeInteraction(drag)
      holder.addInteraction(drag)
    }
    return hit
  }

  // MARK: The drag

  func dragInteraction(_ interaction: UIDragInteraction, itemsForBeginning session: UIDragSession) -> [UIDragItem] {
    guard draggable, !dragging else { return [] }
    let item = UIDragItem(itemProvider: NSItemProvider())
    item.localObject = self
    return [item]
  }

  /// The card as it's drawn, on the page's own colour, only the part on screen: as its menu lifts it.
  func dragInteraction(_ interaction: UIDragInteraction, previewForLifting item: UIDragItem, session: UIDragSession) -> UITargetedDragPreview? {
    guard let card = interaction.view, card.window != nil else { return nil }
    var shown = card.bounds
    var above = card.superview
    while let view = above {
      if view.clipsToBounds { shown = shown.intersection(view.convert(view.bounds, to: card)) }
      above = view.superview
    }
    guard !shown.isEmpty else { return nil }
    let parameters = UIDragPreviewParameters()
    parameters.backgroundColor = .systemBackground
    parameters.visiblePath = UIBezierPath(roundedRect: shown, cornerRadius: 12)
    return UITargetedDragPreview(view: card, parameters: parameters)
  }

  func dragInteraction(_ interaction: UIDragInteraction, sessionIsRestrictedToDraggingApplication session: UIDragSession) -> Bool { true }
  func dragInteraction(_ interaction: UIDragInteraction, sessionAllowsMoveOperation session: UIDragSession) -> Bool { true }

  func dragInteraction(_ interaction: UIDragInteraction, sessionWillBegin session: UIDragSession) {
    dragging = true
    if let window {
      var top: UIView = self
      while let above = top.superview, above !== window { top = above }
      let interaction = UIDropInteraction(delegate: self)
      top.addInteraction(interaction)
      dropping = (top, interaction)
    }
    onCardDragStart(place(session))
  }

  func dragInteraction(_ interaction: UIDragInteraction, sessionDidMove session: UIDragSession) {
    if dragging { onCardDragMove(place(session)) }
  }

  func dragInteraction(_ interaction: UIDragInteraction, session: UIDragSession, willEndWith operation: UIDropOperation) {
    if operation == .cancel || operation == .forbidden { ended(at: place(session), dropped: false) }
  }

  func dragInteraction(_ interaction: UIDragInteraction, session: UIDragSession, didEndWith operation: UIDropOperation) {
    // Said already, by the drop or by its being taken back; this is for neither having come.
    ended(at: place(session), dropped: false)
  }

  // MARK: The drop

  func dropInteraction(_ interaction: UIDropInteraction, canHandle session: UIDropSession) -> Bool {
    session.localDragSession?.items.first?.localObject as? TableCardDragView === self
  }

  func dropInteraction(_ interaction: UIDropInteraction, sessionDidUpdate session: UIDropSession) -> UIDropProposal {
    UIDropProposal(operation: .move)
  }

  func dropInteraction(_ interaction: UIDropInteraction, performDrop session: UIDropSession) {
    ended(at: place(session), dropped: true)
  }

  private func ended(at place: [String: Any], dropped: Bool) {
    guard dragging else { return }
    dragging = false
    if let dropping { dropping.view.removeInteraction(dropping.interaction) }
    dropping = nil
    onCardDragEnd(place.merging(["dropped": dropped]) { $1 })
  }

  private func place(_ session: UIDragDropSession) -> [String: Any] {
    guard let view = dropping?.view ?? window else { return ["x": 0, "y": 0] }
    let at = session.location(in: view)
    return ["x": at.x, "y": at.y]
  }
}
