import { GROUPS } from "../engine/params.js";

function Control({ c, value, onChange }) {
  if (c.type === "help") return <div className="help">{c.text}</div>;
  if (c.type === "check")
    return (
      <div className="check">
        <input type="checkbox" id={c.id} checked={!!value} onChange={e => onChange(c.id, e.target.checked)} />
        <label htmlFor={c.id}>{c.label}</label>
      </div>
    );
  if (c.type === "select")
    return (
      <div className="row">
        <label htmlFor={c.id}>{c.label}</label>
        <select
          id={c.id}
          style={{ gridColumn: "span 2" }}
          value={value}
          onChange={e => onChange(c.id, c.number ? +e.target.value : e.target.value)}
        >
          {c.options.map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </select>
      </div>
    );
  return (
    <div className="row">
      <label htmlFor={c.id}>{c.label}</label>
      <input
        type="range"
        id={c.id}
        min={c.min}
        max={c.max}
        step={c.step || 1}
        value={value}
        onChange={e => onChange(c.id, +e.target.value)}
      />
      <output>{(c.fmt || (v => v))(value)}</output>
    </div>
  );
}

export default function Sidebar({ values, onChange, onReroll, onSurprise }) {
  return (
    <aside>
      <h1>Dirt Town Site Generator</h1>
      <div className="sub">Rugged, road-less sites: build your own way up.</div>

      <div className="row">
        <label htmlFor="name">Site name</label>
        <input
          type="text"
          id="name"
          style={{ gridColumn: "span 2" }}
          value={values.name}
          onChange={e => onChange("name", e.target.value)}
        />
      </div>
      <div className="seedrow">
        <input type="number" title="Seed" value={values.seed} onChange={e => onChange("seed", e.target.value)} />
        <button title="New random seed" onClick={onReroll}>
          🎲 Reroll
        </button>
        <button title="Random seed and random settings" onClick={onSurprise}>
          ✨ Surprise
        </button>
      </div>

      {GROUPS.map(g => (
        <details key={g.title} open={g.open}>
          <summary>{g.title}</summary>
          {g.items.map((c, i) => (
            <Control key={c.id || i} c={c} value={values[c.id]} onChange={onChange} />
          ))}
        </details>
      ))}

      <details>
        <summary>How to install</summary>
        <div className="help">
          1. Download the <code>.toml</code>.
        </div>
        <div className="help">
          2. Put it in a folder of the same name under your saves:
          <br />
          <code>
            …/compatdata/5275590/pfx/drive_c/users/steamuser/Application Data/Dirt
            Town/&lt;id&gt;/sites/&lt;name&gt;/&lt;name&gt;.toml
          </code>
        </div>
        <div className="help">
          3. Close the game first, then open the site from <b>Your sites</b>. In the editor press <b>compute cliffs</b>,
          then <b>Save</b>. The game plays sites up to 1024 × 1024 m; bigger ones open only in the editor.
        </div>
        <div className="help">
          The game holds 65,536 physics bodies in all: every tree and loose rock is one. Keep the estimate below well
          under it.
        </div>
      </details>
    </aside>
  );
}
