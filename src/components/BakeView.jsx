import { useEffect, useRef, useState } from "react";
import { bakeFromSettle, readSettle, packWater } from "../engine/bake/index.js";

// Bake water into a site: open its .toml and the settle file the game wrote for it, see the water before and after,
// download the .toml and its .water.

function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// raw bytes as a zlib stream, as the .water file holds them
async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// a zlib stream's content
async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// The ground shaded by its slope, with the baked water over it: deeper water is darker.
function draw(canvas, { ground, surf }) {
  const { hg, nx, nz } = ground;
  canvas.width = nx;
  canvas.height = nz;
  const ctx = canvas.getContext("2d"),
    img = ctx.createImageData(nx, nz),
    px = img.data;
  let lo = Infinity,
    hi = -Infinity;
  for (const h of hg) {
    if (h < lo) lo = h;
    if (h > hi) hi = h;
  }
  for (let i = 0; i < nx * nz; i++) {
    const o = i * 4;
    px[o + 3] = 255;
    if (surf[i] > -1e29) {
      const d = Math.min(1, (surf[i] - hg[i]) / 2);
      px[o] = 40;
      px[o + 1] = 150 - 70 * d;
      px[o + 2] = 235 - 80 * d;
      continue;
    }
    const tone = 50 + (150 * (hg[i] - lo)) / (hi - lo || 1),
      shade = i % nx ? Math.max(-45, Math.min(45, (hg[i] - hg[i - 1]) * 40)) : 0,
      v = Math.max(0, Math.min(255, tone + shade));
    px[o] = v * 0.92;
    px[o + 1] = v;
    px[o + 2] = v * 0.86;
  }
  ctx.putImageData(img, 0, 0);
}

const Stat = ({ value, label }) => (
  <div className="stat">
    <b>{value}</b>
    <span>{label}</span>
  </div>
);

export default function BakeView({ tabs }) {
  const [file, setFile] = useState(null); // { text, stem }
  const [name, setName] = useState("");
  const [settle, setSettle] = useState(null); // what the game's settle file holds
  const [shore, setShore] = useState(true); // grow sedge and scrub along the water
  const [baked, setBaked] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const canvas = useRef(null), // after: the baked water
    beforeCanvas = useRef(null); // before: the water the site starts with as its .toml stands

  const open = async f => {
    if (!f) return;
    const stem = f.name.replace(/\.toml$/i, "");
    setName(stem + "_baked");
    setFile({ text: await f.text(), stem });
  };

  const openSettle = async f => {
    if (!f) return setSettle(null);
    try {
      setSettle(await readSettle(new Uint8Array(await f.arrayBuffer()), inflate));
      setError("");
    } catch (e) {
      setSettle(null);
      setError(String(e.message || e));
    }
  };

  // bake again whenever a file or a setting changes
  useEffect(() => {
    if (!file || !settle) return setBaked(null);
    setBusy(true);
    const t = setTimeout(() => {
      try {
        setBaked(bakeFromSettle(file.text, settle, "site.water", shore));
        setError("");
      } catch (e) {
        setBaked(null);
        setError(String(e.message || e));
      }
      setBusy(false);
    }, 30);
    return () => clearTimeout(t);
  }, [file, settle, shore]);

  useEffect(() => {
    if (!baked) return;
    if (canvas.current) draw(canvas.current, baked);
    if (beforeCanvas.current) draw(beforeCanvas.current, { ground: baked.ground, surf: baked.before.surf });
  }, [baked]);

  const safeName = name.trim().replace(/[^A-Za-z0-9_-]+/g, "_") || "site";
  const save = async () => {
    // the bake again under the chosen name, so the row in the .toml names the .water beside it
    const out = bakeFromSettle(file.text, settle, `${safeName}.water`, shore);
    const water = packWater(out, await deflate(out.raw), out.site.cellSize);
    const toml = out.toml.replace(/^name\s*=\s*"[^"]*"/m, `name = "${safeName}"`);
    download(new Blob([toml], { type: "text/plain" }), `${safeName}.toml`);
    setTimeout(() => download(new Blob([water]), `${safeName}.water`), 400);
  };

  const s = baked?.stats;
  const waiting = busy
    ? "Baking…"
    : !file
      ? "Open a site's .toml and the settle file the game wrote for it."
      : !settle
        ? "Now pick the site's settle file: the bake is the water the game ran."
        : "";
  return (
    <>
      <aside>
        <header>
          {tabs}
          <h1>Dirt Town Water Baker</h1>
          <div className="sub">The site starts with its rivers and ponds already full, as Valley does.</div>
        </header>
        <label className="field">
          <span className="label">1. Site file (.toml)</span>
          <input type="file" accept=".toml" onChange={e => open(e.target.files[0])} />
        </label>
        <label className="field">
          <span className="label">2. The game's settle file (.settle)</span>
          <input type="file" accept=".settle" onChange={e => openSettle(e.target.files[0])} />
          <div className="help">
            The water the game itself ran, streams included. To get one: give the site a settle row, load it once for
            play, then pick the newest file in the game's settle/ folder.
          </div>
        </label>
        <label className="field">
          <span className="label">3. Save as</span>
          <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="site name" />
          <div className="help">
            The two files are named after this, and so is the site in the game's list. Put both in the game's sites/
            {safeName}/ folder.
          </div>
        </label>
        <label className="check">
          <input type="checkbox" checked={shore} onChange={e => setShore(e.target.checked)} /> Grow sedge and scrub
          along the water
        </label>
        <div className="help">
          The bake replaces the site's water_level and settle rows: the site loads with the baked water and does not run
          the water for minutes first.
        </div>
      </aside>
      <main>
        <div className="bar">
          <div className="legend">
            <span>
              <i className="sw" style={{ background: "#2896eb" }} />
              water (deeper is darker)
            </span>
          </div>
          <div className="grow" />
          <button className="primary" disabled={!baked || busy} onClick={save}>
            ⬇ Download .toml and .water
          </button>
        </div>
        <div className="stage">
          {baked ? (
            <div className="compare">
              <figure>
                <figcaption>
                  <b>Before</b> the site as its .toml stands: {Math.round(baked.before.wetArea).toLocaleString()} m² of
                  water at the start, the springs not yet run
                </figcaption>
                <canvas ref={beforeCanvas} />
              </figure>
              <figure>
                <figcaption>
                  <b>After</b> baked: {Math.round(s.wetArea).toLocaleString()} m² of water from the first moment
                </figcaption>
                <canvas ref={canvas} />
              </figure>
            </div>
          ) : (
            <div className="sub">{waiting}</div>
          )}
        </div>
        {error && <pre className="error">{error}</pre>}
        {baked && (
          <div className="changes">
            <b>The .toml, before and after</b>
            {baked.changes.map(c => (
              <span key={c.what} className={c.sign === "+" ? "added" : "removed"}>
                {c.sign} {c.count > 1 ? `${c.count} × ` : ""}
                {c.what}
              </span>
            ))}
            <span className="same">every other row unchanged</span>
          </div>
        )}
        {s && (
          <div className="stats">
            <Stat value={baked.site.name} label="site" />
            <Stat value={`${Math.round(s.wetArea).toLocaleString()} m²`} label="water" />
            <Stat value={s.springs} label="springs" />
            <Stat value={s.blocks.toLocaleString()} label="bake blocks" />
            {s.rowsUnread > 0 && <Stat value={s.rowsUnread} label="rows not read, left as they are" />}
          </div>
        )}
      </main>
    </>
  );
}
