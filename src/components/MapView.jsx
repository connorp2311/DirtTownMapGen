import { useEffect, useRef, useState } from "react";
import { render } from "../engine/render2d.js";
import { STEP } from "../engine/generate.js";
import { clamp } from "../engine/util.js";

// The 2D hillshade map. Click moves the spawn yard, double-click puts it back to automatic.
export default function MapView({ site, labels, busy, hidden, ms, onSpawn, canvasRef }) {
  const own = useRef(null),
    ref = canvasRef || own;
  const [hover, setHover] = useState("");

  useEffect(() => {
    if (site && ref.current) render(site, ref.current, { labels });
  }, [site, labels, ref]);

  const toMap = e => {
    const r = ref.current.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * site.S, ((e.clientY - r.top) / r.height) * site.S];
  };
  const move = e => {
    if (!site) return;
    const [x, z] = toMap(e),
      g = site,
      j = clamp(Math.round(x / STEP), 0, g.n - 1),
      i = clamp(Math.round(z / STEP), 0, g.n - 1);
    const h = g.H[i * g.n + j];
    setHover(
      `x ${Math.round(x)}  z ${Math.round(z)}  ·  ${(g.BASE + h).toFixed(1)} m  (${h < g.WATER ? "under water" : Math.round(g.SLOPE[i * g.n + j]) + "° slope"})`,
    );
  };

  return (
    <>
      <canvas
        id="map"
        ref={ref}
        width={1024}
        height={1024}
        className={busy ? "busy" : ""}
        style={{ visibility: hidden ? "hidden" : "visible" }}
        title={ms ? `generated in ${ms} ms` : ""}
        onClick={e => site && onSpawn(toMap(e).map(v => clamp(v, 60, site.S - 60)))}
        onDoubleClick={() => onSpawn(null)}
        onMouseMove={move}
        onMouseLeave={() => setHover("")}
      />
      {!hidden && hover && <div id="hover">{hover}</div>}
    </>
  );
}
