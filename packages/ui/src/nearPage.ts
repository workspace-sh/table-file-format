// Whether something in a page is near enough to what's on screen to be worth
// holding in full: a gallery's pictures, which at a phone's screen take about
// 6 MB each while drawn, wherever in the page they are.

/** How far past the screen a picture is drawn, in screens: loaded before a scroll reaches it. */
const AHEAD = 1;
/** And how far past it one already drawn is let go: farther, so one at the edge isn't loaded and let go in turns. */
const LET_GO = 1.75;

/** `top` and `height` are the thing's within the page; `page` is where the page is scrolled and how much shows. */
export function isNearPage(top: number, height: number, page: { offset: number; height: number }, drawn: boolean): boolean {
  // A page not laid out yet says nothing of what is on screen.
  if (page.height <= 0) return drawn;
  const reach = page.height * (drawn ? LET_GO : AHEAD);
  return top + height >= page.offset - reach && top <= page.offset + page.height + reach;
}
