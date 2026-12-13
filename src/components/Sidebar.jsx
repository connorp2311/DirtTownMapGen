import { CONTROLS, GROUPS, defaultValues } from "../engine/params.js";

const DEFAULTS = defaultValues();
const isChanged = (c, values) => !c.notParam && values[c.id] !== DEFAULTS[c.id];
// the controls of a group, with the tick boxes of a "checks" item counted one by one
const controlsOf = group => group.items.flatMap(c => (c.type === "checks" ? c.items : [c])).filter(c => c.id);

// A small button that puts one setting back to its default. It keeps its place when hidden, so rows do not jump.
function Reset({ c, values, onReset }) {
  const changed = isChanged(c, values);
  return (
    <button
      className="reset"
      style={{ visibility: changed ? "visible" : "hidden" }}
      title={`Back to the default (${(c.fmt || String)(DEFAULTS[c.id])})`}
      aria-label={`Reset ${c.label}`}
      onClick={() => onReset([c.id])}
    >
      ↺
    </button>
  );
}

function Check({ c, values, onChange }) {
  const off = c.needs && !values[c.needs];
  return (
    <label className={`check${off ? " off" : ""}${isChanged(c, values) ? " changed" : ""}`} title={c.hint}>
      <input type="checkbox" checked={!!values[c.id]} disabled={off} onChange={e => onChange(c.id, e.target.checked)} />
      {c.label}
    </label>
  );
}

function Control({ c, values, onChange, onReset }) {
  if (c.type === "help") return <div className="help">{c.text}</div>;
  if (c.type === "check") return <Check c={c} values={values} onChange={onChange} />;
  if (c.type === "checks")
    return (
      <fieldset className="checks">
        <legend>{c.label}</legend>
        {c.items.map(item => (
          <Check key={item.id} c={item} values={values} onChange={onChange} />
        ))}
      </fieldset>
    );

  const value = values[c.id];
  const off = c.needs && !values[c.needs];
  const rowClass = `row${off ? " off" : ""}${isChanged(c, values) ? " changed" : ""}`;

  if (c.type === "choice")
    return (
      <div className={rowClass} title={c.hint}>
        <span className="label">{c.label}</span>
        <div className="choice" role="radiogroup" aria-label={c.label}>
          {c.options.map(([optionValue, text]) => (
            <button
              key={optionValue}
              role="radio"
              aria-checked={value === optionValue}
              className={value === optionValue ? "on" : ""}
              onClick={() => onChange(c.id, optionValue)}
            >
              {text}
            </button>
          ))}
        </div>
      </div>
    );

  return (
    <div className={rowClass} title={c.hint}>
      <label htmlFor={c.id}>{c.label}</label>
      <input
        type="range"
        id={c.id}
        min={c.min}
        max={c.max}
        step={c.step || 1}
        value={value}
        disabled={off}
        onChange={e => onChange(c.id, +e.target.value)}
      />
      <output>{(c.fmt || String)(value)}</output>
      <Reset c={c} values={values} onReset={onReset} />
    </div>
  );
}

function Group({ group, values, onChange, onReset }) {
  const changed = controlsOf(group).filter(c => isChanged(c, values));
  return (
    <details open>
      <summary>
        <span>{group.title}</span>
        {changed.length > 0 && (
          <button
            className="groupreset"
            title={`Put these ${changed.length} back to their defaults`}
            onClick={e => {
              e.preventDefault(); // do not fold the group
              onReset(changed.map(c => c.id));
            }}
          >
            {changed.length} changed · reset
          </button>
        )}
      </summary>
      {group.items.map((c, i) => (
        <Control key={c.id || i} c={c} values={values} onChange={onChange} onReset={onReset} />
      ))}
    </details>
  );
}

export default function Sidebar({ tabs, values, onChange, onReset, onReroll, onSurprise }) {
  const changedIds = CONTROLS.filter(c => isChanged(c, values)).map(c => c.id);
  return (
    <aside>
      <header>
        {tabs}
        <h1>Dirt Town Site Generator</h1>
        <div className="sub">Rugged, road-less sites: build your own way up.</div>

        <div className="namerow">
          <label htmlFor="name">Name</label>
          <input type="text" id="name" value={values.name} onChange={e => onChange("name", e.target.value)} />
          <label htmlFor="seed">Seed</label>
          <input type="number" id="seed" value={values.seed} onChange={e => onChange("seed", e.target.value)} />
        </div>
        <div className="actions">
          <button title="A new random seed, same settings" onClick={onReroll}>
            🎲 Reroll
          </button>
          <button title="A random seed and random settings" onClick={onSurprise}>
            ✨ Surprise
          </button>
          <button
            title="Put every setting back to its default"
            disabled={changedIds.length === 0}
            onClick={() => onReset(changedIds)}
          >
            ↺ Reset all
          </button>
        </div>
      </header>

      {GROUPS.map(group => (
        <Group key={group.title} group={group} values={values} onChange={onChange} onReset={onReset} />
      ))}

      <details>
        <summary>
          <span>How to install</span>
        </summary>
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
