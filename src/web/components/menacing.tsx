/** Where the ゴゴゴ groups sit around their parent (relative positioning needed), in percent and degrees. */
const SPOTS = [
  { top: "-6%", left: "-11%", size: 44, tilt: -12, delay: 0 },
  { top: "52%", left: "-7%", size: 28, tilt: 8, delay: 0.12 },
  { top: "-14%", right: "-9%", size: 50, tilt: 10, delay: 0.06 },
  { top: "50%", right: "-12%", size: 34, tilt: -6, delay: 0.18 },
];

/**
 * Menacing sound effects around a block (see .menacing in index.css). `intro`: each glyph slams in, one after the
 * other, behind focus lines; `active`: they pop in and tremble; otherwise they drift faintly. Decorative only.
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
          style={{ ...position, fontSize: size, ["--tilt" as string]: `${tilt}deg`, ["--delay" as string]: `${delay}s` }}
        >
          {[0, 1, 2].map((glyph) => <span key={glyph} style={{ ["--i" as string]: glyph }}>ゴ</span>)}
        </div>
      ))}
    </div>
  );
}
