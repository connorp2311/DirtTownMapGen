import { useCallback, useRef, useState } from "react";
import Sidebar from "./components/Sidebar.jsx";
import MapView from "./components/MapView.jsx";
import View3D from "./components/View3D.jsx";
import BakeView from "./components/BakeView.jsx";
import ToolTabs from "./components/ToolTabs.jsx";
import { Stats, Checks } from "./components/Stats.jsx";
import { useSite } from "./useSite.js";
import { defaultValues, PRESETS, surprise } from "./engine/params.js";
import { glDraw } from "./engine/view3d.js";
import { LEGEND } from "./engine/render2d.js";

const DEFAULTS = defaultValues();
const PRESET_SETTINGS = PRESETS.normal; // the settings a difficulty preset sets

function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// The page holds two tools, picked by the tabs at the top of the sidebar: the site generator, and the water baker for
// a site that already exists. The generator stays mounted (hidden) while the baker is open, so its settings are still
// there on the way back. The address keeps the choice (#bake), so a reload or a link opens the same tool.
export default function App() {
  const [tool, setTool] = useState(() => (location.hash === "#bake" ? "bake" : "generate"));
  const pick = next => {
    setTool(next);
    history.replaceState(null, "", next === "bake" ? "#bake" : location.pathname + location.search);
  };
  const tabs = <ToolTabs tool={tool} onTool={pick} />;
  return (
    <>
      <div style={{ display: tool === "bake" ? "none" : "contents" }}>
        <Generator tabs={tabs} />
      </div>
      {tool === "bake" && <BakeView tabs={tabs} />}
    </>
  );
}

function Generator({ tabs }) {
  const [values, setValues] = useState(defaultValues);
  const [spawn, setSpawn] = useState(null); // [x, z] in metres, or null for automatic
  const [view3d, setView3d] = useState(false);
  const [labels, setLabels] = useState(true);
  const [cliffPaths, setCliffPaths] = useState(true);
  const { site, toml, busy, ms, error } = useSite(values, spawn);
  const mapRef = useRef(null),
    glRef = useRef(null),
    labelRef = useRef(null);

  const onChange = useCallback((id, v) => {
    if (id === "seed" || id === "size" || id === "edge") setSpawn(null); // a new layout: the spawn goes back to automatic
    setValues(old => {
      if (id === "preset") return { ...old, ...PRESETS[v], preset: v };
      const next = { ...old, [id]: v };
      if (id in PRESET_SETTINGS) next.preset = ""; // one of a preset's own settings moved: the settings are custom now
      return next;
    });
  }, []);

  // put the named settings back to their defaults
  const onReset = useCallback(ids => {
    if (ids.includes("size") || ids.includes("edge")) setSpawn(null);
    setValues(old => {
      const next = { ...old };
      for (const id of ids) next[id] = DEFAULTS[id];
      if (ids.some(id => id in PRESET_SETTINGS)) next.preset = "";
      return next;
    });
  }, []);

  const savePng = () => {
    const name = (site ? site.p.name : "site") + (view3d ? "-3d" : "-preview") + ".png";
    if (!view3d) return mapRef.current.toBlob(b => download(b, name));
    glDraw(); // the 3D view with its labels laid over it
    const c = document.createElement("canvas"),
      gc = glRef.current;
    c.width = gc.width;
    c.height = gc.height;
    const x = c.getContext("2d");
    x.drawImage(gc, 0, 0);
    x.drawImage(labelRef.current, 0, 0);
    c.toBlob(b => download(b, name));
  };

  return (
    <>
      <Sidebar
        tabs={tabs}
        values={values}
        onChange={onChange}
        onReset={onReset}
        onReroll={() => {
          setSpawn(null);
          setValues(v => ({ ...v, seed: Math.floor(Math.random() * 1e6) }));
        }}
        onSurprise={() => {
          setSpawn(null);
          setValues(v => surprise(v));
        }}
      />
      <main>
        <div className="bar">
          <div className="legend">
            {LEGEND.map(([c, t]) => (
              <span key={t}>
                <i className="sw" style={{ background: c }} />
                {t}
              </span>
            ))}
          </div>
          <div className="grow" />
          <label className="check" style={{ margin: 0 }}>
            <input type="checkbox" checked={labels} onChange={e => setLabels(e.target.checked)} /> Labels
          </label>
          <label className="check" style={{ margin: 0 }}>
            <input type="checkbox" checked={cliffPaths} onChange={e => setCliffPaths(e.target.checked)} /> Cliff paths
          </label>
          <button onClick={() => setView3d(v => !v)}>{view3d ? "2D map" : "3D view"}</button>
          <button onClick={savePng} disabled={!site}>
            Save preview
          </button>
          <button
            className="primary"
            disabled={!site}
            onClick={() => download(new Blob([toml], { type: "text/plain" }), site.p.name + ".toml")}
          >
            ⬇ Download .toml
          </button>
        </div>
        <div className="stage">
          <MapView
            site={site}
            labels={labels}
            busy={busy}
            ms={ms}
            hidden={view3d}
            onSpawn={setSpawn}
            canvasRef={mapRef}
          />
          <View3D site={site} on={view3d} labels={labels} cliffPaths={cliffPaths} glRef={glRef} labelRef={labelRef} />
        </div>
        {error && <pre className="error">{error}</pre>}
        {site && <Stats site={site} toml={toml} />}
        {site && <Checks site={site} />}
      </main>
    </>
  );
}
