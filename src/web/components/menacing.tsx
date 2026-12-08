/**
 * Manga sound effects, as a page of the series lays them out: one character per page load, never mixed. Each one has
 * two blocks: its own sound (rush cry, Ripple, stand…) and the tension sound the whole series uses (ゴゴゴゴ or ドドドド).
 * Sources: jojowiki.com/List_of_JoJo_Sound_Effects (メメタァ, シャワアアア); the rush cries and Tusk's cry are the
 * printed ones of the manga. Only sounds, no names or pictures.
 */
const PAGES = [
  { sound: "メメタァ", tension: "ゴゴゴゴ" }, // Part 1: the Ripple lesson (the frog on the rock)
  { sound: "シャワアアア", tension: "ドドドド" }, // Part 2: the sun on the Ripple user marching to the hotel
  { sound: "オラオラオラ", tension: "ゴゴゴゴ" }, // Part 3: the stand rush
  { sound: "無駄無駄無駄", tension: "ゴゴゴゴ" }, // Part 5: the stand rush
  { sound: "チュミミ〜ン", tension: "ドドドド" }, // Part 7: the nail stand's cry
  { sound: "ニョホホ", tension: "ドドドド" }, // Part 7: the steel-ball user's laugh
];

/** Another page than the last one seen in this tab, so each reload changes. */
function drawPage(): (typeof PAGES)[number] {
  let last = -1;
  try {
    last = Number(sessionStorage.getItem("rohan-menace") ?? -1);
  } catch {
    // Storage blocked: any page.
  }
  let index = Math.floor(Math.random() * (PAGES.length - 1));
  if (index >= last && last >= 0) index++;
  try {
    sessionStorage.setItem("rohan-menace", String(index));
  } catch {
    // Same as above.
  }
  return PAGES[index]!;
}
const PAGE = drawPage();

/** Where the blocks sit around their parent (relative positioning needed): the character's sound big on one side. */
const SPOTS = [
  { top: "-16%", right: "-10%", size: 50, tilt: 8, delay: 0, text: PAGE.sound },
  { top: "-4%", left: "-11%", size: 42, tilt: -10, delay: 0.1, text: PAGE.tension },
];

/**
 * Sound effects around a block (see .menacing in index.css). `intro`: each glyph lands in turn, behind focus lines;
 * `active`: they pop in; otherwise they drift faintly. Hovering the logo makes them rise and pulse in a loop, as in
 * the anime. Decorative only.
 */
export function Menacing({ active, intro }: { active: boolean; intro: boolean }) {
  return (
    <div
      aria-hidden="true"
      data-menacing={active ? "on" : intro ? "intro" : "off"}
      className="pointer-events-none absolute inset-0 -z-10 max-sm:hidden"
    >
      {intro && <div className="focus-lines" />}
      {SPOTS.map(({ size, tilt, delay, text, ...position }, index) => {
        const glyphs = [...text];
        return (
          <div
            key={index}
            className="menacing"
            style={{
              ...position,
              // Long sounds get smaller glyphs, so every block keeps about the same height.
              fontSize: size * Math.min(1, 4 / glyphs.length),
              ["--tilt" as string]: `${tilt}deg`,
              ["--delay" as string]: `${delay}s`,
              ["--n" as string]: glyphs.length,
            }}
          >
            {glyphs.map((glyph, order) => (
              // Written top to bottom, as in the manga: long-vowel marks turn upright.
              <span key={order} className={"〜ー".includes(glyph) ? "rotate-90" : undefined} style={{ ["--i" as string]: order }}>{glyph}</span>
            ))}
          </div>
        );
      })}
    </div>
  );
}
