// table-app's drop-in for a `.table` drawn inside a document, over
// table-ui's views (embedView.shared.tsx). The frame and dialog are each
// platform's: a bundler takes embedFrame.web.tsx on the web and
// embedFrame.tsx on iOS, Android and macOS, as table-ui's own files do.

export { EMBED_MAX_HEIGHT, TableEmbed, type EmbedIndex, type TableEmbedProps } from "./embedFrame";
export { TableNaming } from "./tableNaming.tsx";
export { UndoToastView } from "./undoToastView.tsx";
export { useChangesElsewhere, writeEverything } from "./react.ts";
export { useEmbedPreview, type EmbedPreviewing } from "./embedPreviewHook.ts";
export { embedQueue, useEmbedTurn, useReadEmbedsEarly, type EmbedPage, type EmbedQueue } from "./embedTurns.ts";
