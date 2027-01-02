import { cleanup, render, screen, userEvent, waitFor } from "@gtkx/testing";
import type { Row, TableSchema, View } from "@workspace.sh/table-core";
import { LayoutView } from "@workspace.sh/table-gtk";
import { createServer, type Server } from "node:http";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

// A gallery led by a picture's address on the web: fetched only once the reader has agreed to its
// site, asked about from the picture's place, and never fetched or asked about without a way to ask.
// Requests are seen on a real listening socket: the claim is about a request leaving the machine.

// A 1×1 PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let server: Server;
let origin = "";
let hits: string[] = [];

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    server = createServer((request, response) => {
      hits.push(request.url ?? "");
      response.writeHead(200, { "content-type": "image/png" });
      response.end(PNG);
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      origin = `http://127.0.0.1:${typeof address === "object" && address !== null ? address.port : 0}`;
      resolve();
    });
  });
});
afterAll(() => server.close());
afterEach(async () => {
  hits = [];
  await cleanup();
});

const schema = { fields: [{ name: "name", type: "string" }, { name: "photo", type: "string", format: "uri" }] } as TableSchema;
const view: View = { id: "g", name: "G", layout: "gallery", gallery_field: "photo" };
const rows = (name = "one"): Row[] => [{ id: "1", name: "One", photo: `${origin}/${name}.png` }];

it("asks before fetching, and fetches once the reader agrees", async () => {
  let agreed = false;
  const asked: string[] = [];
  const places: ({ top: number; left: number; width: number; height: number } | undefined)[] = [];
  await render(
    <LayoutView
      layout="gallery"
      view={view}
      rows={rows()}
      schema={schema}
      remoteImages={{ mayLoad: () => agreed, ask: async (url, at) => (asked.push(url), places.push(at), (agreed = true)) }}
    />,
  );
  const label = await screen.findByText("Load One");
  expect(hits).toEqual([]);
  // The picture's place takes the press (its button only shows it): the card around it would open the row's page.
  let place = label.getParent();
  while (place && !place.getTooltipText()) place = place.getParent();
  await userEvent.click(place!);
  await waitFor(() => expect(hits).toEqual(["/one.png"]));
  expect(asked).toEqual([`${origin}/one.png`]);
  // Where it is in the window, to point a popover at.
  expect(places[0]!.width).toBeGreaterThan(100);
  expect(places[0]!.height).toBeGreaterThan(100);
  expect(places[0]!.left).toBeGreaterThanOrEqual(0);
  expect(places[0]!.top).toBeGreaterThanOrEqual(0);
  await waitFor(() => expect(screen.queryByText("Load One")).toBeNull());
});

it("with no way to ask, never fetches, and keeps the picture's place empty, not its address", async () => {
  await render(<LayoutView layout="gallery" view={view} rows={rows("three")} schema={schema} remoteImages={{ mayLoad: () => false }} />);
  await new Promise((r) => setTimeout(r, 300));
  expect(hits).toEqual([]);
  expect(screen.queryByText("Load One")).toBeNull();
  expect(screen.queryByText(/127\.0\.0\.1/)).toBeNull();
});

it("a site the reader already agreed to is fetched without asking", async () => {
  // A picture of its own: one already fetched is drawn again from memory.
  await render(<LayoutView layout="gallery" view={view} rows={rows("two")} schema={schema} remoteImages={{ mayLoad: () => true }} />);
  await waitFor(() => expect(hits).toEqual(["/two.png"]));
});
