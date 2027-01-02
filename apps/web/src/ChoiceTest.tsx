// Development only (`#choices-test`): a field's choices by what they look like
// (D77), in every place a choice is drawn: pictures, icons by name, emoji and
// colours together in one list, each alone in its own, and all 48 icons. The
// pictures are drawn here, as a host would find them beside the file; one is
// missing, and falls back to its icon. `#choices-test/<case>` opens one. Not
// in a production build.

import { useEffect, useReducer, useState } from "react";
import { css, html } from "react-strict-dom";
import { initialAppState, tableApp, viewCallbacks, derive } from "@workspace.sh/table-app";
import { CHOICE_ICONS, type Field, type ParsedTable, type View } from "@workspace.sh/table-core";
import { AttachmentsProvider, BoardView, DisplaySettingsProvider, ListView, TableView, ViewSettings } from "@workspace.sh/table-ui";

const picture = (sky: string, land: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40"><rect width="60" height="40" fill="${sky}"/><circle cx="36" cy="13" r="6" fill="#ffe28a"/><path d="M0 30 18 14l14 14 8-6 20 14v4H0z" fill="${land}"/></svg>`)}`;
const FILES: Record<string, string> = { "pictures/lake.svg": picture("#8ec9f0", "#2f6f4f"), "pictures/hills.svg": picture("#f5b58a", "#7a4a8c") };

const where: Field = {
  id: "aaaaaaaaaaaaa",
  name: "where",
  title: "Where",
  type: "string",
  categories: [
    { value: "lake", label: "By the lake", color: "blue", icon: "boat", image: "pictures/lake.svg" },
    { value: "hills", label: "In the hills", color: "orange", image: "pictures/hills.svg" },
    { value: "town", label: "In town", color: "purple", icon: "building" },
    { value: "gone", label: "Picture missing", color: "green", icon: "leaf", image: "pictures/missing.jpg" },
    { value: "web", label: "Picture on the web", color: "red", image: "https://example.org/no.jpg" },
    { value: "beach", label: "Beach", icon: "🏖️" },
    { value: "home", label: "At home", icon: "home" },
    "anywhere",
  ],
};
const by: Field = {
  id: "bbbbbbbbbbbbb",
  name: "by",
  title: "Getting there",
  type: "array",
  categories: [
    { value: "walk", label: "On foot", color: "green", icon: "walk" },
    { value: "bike", label: "Bike", color: "lime", icon: "bike" },
    { value: "bus", label: "Bus", color: "yellow", icon: "bus" },
    { value: "train", label: "Train", color: "teal", icon: "train" },
    { value: "car", label: "Car", icon: "car" },
  ],
};
const stage: Field = { id: "ccccccccccccc", name: "stage", title: "Stage", type: "string", categories: [{ value: "idea", label: "Idea", color: "gray" }, { value: "booked", label: "Booked", color: "green" }] };
const trips: ParsedTable = {
  path: "",
  schema: { fields: [{ id: "ddddddddddddd", name: "name", title: "Trip", type: "string" }, where, by, stage] },
  rows: [
    { id: "r1", name: "Swim", where: "lake", by: ["walk", "bike"], stage: "booked" },
    { id: "r2", name: "Long walk", where: "hills", by: ["train", "walk", "bus"], stage: "idea" },
    { id: "r3", name: "Museum", where: "town", by: ["bus"], stage: "booked" },
    { id: "r4", name: "Woods", where: "gone", by: ["car"], stage: "idea" },
    { id: "r5", name: "Market", where: "web", by: [], stage: "idea" },
    { id: "r6", name: "Castles", where: "beach", by: ["train"], stage: "idea" },
    { id: "r7", name: "Reading", where: "home", stage: "booked" },
    { id: "r8", name: "Surprise", where: "anywhere", by: ["car", "walk"], stage: "idea" },
  ],
  views: [
    { id: "v1", name: "All", layout: "table", filter: [{ field: "where", operator: "eq", value: "lake" }] },
    { id: "v2", name: "By place", layout: "board", board_field: "where" },
    { id: "v3", name: "List", layout: "list" },
  ] as View[],
  meta: { title: "Trips" },
  bodies: {},
};
const icons: ParsedTable = {
  ...trips,
  schema: { fields: [{ id: "eeeeeeeeeeeee", name: "name", title: "Name", type: "string" }, { id: "fffffffffffff", name: "icon", title: "Icon", type: "string", categories: CHOICE_ICONS.map((icon, i) => ({ value: icon, icon, color: (["blue", "green", "orange", "pink", "purple", "gray"] as const)[i % 6]! })) }] },
  rows: CHOICE_ICONS.map((icon) => ({ id: icon, name: icon, icon })),
  views: [{ id: "v1", name: "All", layout: "table" }] as View[],
};

const CASES = ["table", "board", "list", "settings", "icons"] as const;
const PREFIX = "#choices-test/";

function Shown({ name }: { name: (typeof CASES)[number] }) {
  const [state, dispatch] = useReducer(tableApp, undefined, () => initialAppState({ tables: { "t/trips": name === "icons" ? icons : trips }, bundles: { t: {} } }));
  const derived = derive(state);
  const { table } = derived;
  const view = table.views[name === "board" ? 1 : name === "list" ? 2 : 0]!;
  const shared = { view: name === "settings" ? view : { ...view, filter: undefined }, schema: table.schema, rows: table.rows, bodies: {}, ...viewCallbacks(state, dispatch, () => `n${state.tables[state.active]!.rows.length}`) };
  if (name === "settings") return <ViewSettings view={view} schema={table.schema} onChange={(patch) => dispatch({ type: "updateView", patch })} onClose={() => {}} />;
  if (name === "board") return <BoardView {...shared} />;
  if (name === "list") return <ListView {...shared} />;
  return <TableView {...shared} />;
}

export function ChoiceTest() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  const name = CASES.find((c) => hash === `${PREFIX}${c}`);
  return (
    <DisplaySettingsProvider value={{}}>
      <AttachmentsProvider value={() => undefined} choices={(path) => FILES[path]}>
        <html.div style={styles.page}>
          {name ? (
            <Shown key={name} name={name} />
          ) : (
            CASES.map((c) => (
              <html.a key={c} href={`${PREFIX}${c}`}>
                {c}
              </html.a>
            ))
          )}
        </html.div>
      </AttachmentsProvider>
    </DisplaySettingsProvider>
  );
}

const styles = css.create({
  page: { display: "flex", flexDirection: "column", gap: 12, padding: 20, minHeight: "100vh", boxSizing: "border-box", backgroundColor: { default: "#ffffff", "@media (prefers-color-scheme: dark)": "#0e0e10" } },
});
