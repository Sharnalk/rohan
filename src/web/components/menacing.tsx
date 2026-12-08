/** Where the groups of glyphs sit around their parent (relative positioning needed), in percent and degrees. */
const SPOTS = [
  { top: "-6%", left: "-11%", size: 44, tilt: -12, delay: 0 },
  { top: "52%", left: "-7%", size: 28, tilt: 8, delay: 0.12 },
  { top: "-14%", right: "-9%", size: 50, tilt: 10, delay: 0.06 },
  { top: "50%", right: "-12%", size: 34, tilt: -6, delay: 0.18 },
];

/** Manga sound effects, one drawn at random for each page load: menace, rumble, rush of blows, "useless", breath, spin. */
const SOUNDS = ["ゴゴゴ", "ドドド", "オラオラ", "無駄無駄", "コォォォ", "回転回転"];
const SOUND = [...SOUNDS[Math.floor(Math.random() * SOUNDS.length)]!];

/**
 * Sound effects around a block (see .menacing in index.css). `intro`: each glyph lands in turn, behind focus lines;
 * `active`: they pop in; otherwise they drift faintly. Hovering the logo lights them up. Decorative only.
 */
export function Menacing({ active, intro }: { active: boolean; intro: boolean }) {
  return (
    <div
      aria-hidden="true"
      data-menacing={active ? "on" : intro ? "intro" : "off"}
      className="pointer-events-none absolute inset-0 -z-10 max-sm:hidden"
    >
      {intro && <div className="focus-lines" />}
      {SPOTS.map(({ size, tilt, delay, ...position }, index) => (
        <div
          key={index}
          className="menacing"
          style={{ ...position, fontSize: size * Math.min(1, 3 / SOUND.length), ["--tilt" as string]: `${tilt}deg`, ["--delay" as string]: `${delay}s`, ["--n" as string]: SOUND.length }}
        >
          {SOUND.map((glyph, order) => <span key={order} style={{ ["--i" as string]: order }}>{glyph}</span>)}
        </div>
      ))}
    </div>
  );
}
