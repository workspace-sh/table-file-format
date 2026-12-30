// `@workspace.sh/table-ui/form`: the form as whoever fills it in sees it.
// A file of its own so the bundler picks the platform's: TableForm.ios.tsx
// on the iPhone (SwiftUI's grouped form), TableForm.tsx elsewhere.

export * from "./TableForm";
export { draftNow, useFormPicture, type FormPicture, type PictureAction, type PictureKeyboard, type PictureContent, type PictureRow, type PictureSection } from "./formPicture";
export type { AnswerFacts, AnswerFactsOf, Asker } from "./formInformation";
