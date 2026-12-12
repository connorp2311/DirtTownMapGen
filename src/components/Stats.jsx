const Stat = ({ value, label, cls }) => (
  <div className="stat">
    <b className={cls}>{value}</b>
    <span>{label}</span>
  </div>
);

export function Stats({ site, toml }) {
  const MB = (toml.length / 1e6).toFixed(1);
  const s = site.stats,
    p = site.p,
    f = site.feats;
  const cls = s.bodies > 50000 ? "bad" : s.bodies > 38000 ? "warn" : "ok";
  const miss = [];
  if (f.tiers.length < p.tiers) miss.push(`${f.tiers.length}/${p.tiers} stepped peaks`);
  if (f.mesas.length < p.mesas) miss.push(`${f.mesas.length}/${p.mesas} mesa fields`);
  if (f.craters.length < p.craters) miss.push(`${f.craters.length}/${p.craters} craters`);
  return (
    <div className="stats">
      <Stat value={`${site.S} m`} label="size" />
      <Stat value={`${Math.round(s.relief[0])} … ${Math.round(s.relief[1])} m`} label="relief" />
      <Stat value={`${Math.round(s.forest * 100)}%`} label="forest" />
      <Stat value={`${Math.round(s.water * 100)}%`} label="water" />
      <Stat value={f.deposits.length} label="mining sites" />
      <Stat value={(f.rivers || []).length} label="rivers" />
      <Stat value={`~${s.trees.toLocaleString()}`} label="trees (est.)" />
      <Stat value={`~${s.bodies.toLocaleString()} / 65,536`} label="physics bodies (est.)" cls={cls} />
      <Stat value={s.rows.toLocaleString()} label={`rows · ${MB} MB`} />
      {miss.length > 0 && (
        <Stat value={miss.join(", ")} label="no room on this map: try a bigger size or another seed" cls="warn" />
      )}
    </div>
  );
}

const ICON = { ok: "✓", warn: "!", bad: "✗" };

export function Checks({ site }) {
  const bad = site.checks.filter(c => c.state !== "ok").length;
  const cls = bad ? (site.checks.some(c => c.state === "bad") ? "bad" : "warn") : "ok";
  return (
    <details id="checks" className={cls}>
      <summary>
        Checks: {site.checks.length - bad} of {site.checks.length} pass{bad ? ` · ${bad} to look at` : ""}
      </summary>
      {site.checks.map((c, i) => (
        <div key={i} className={`chk ${c.state}`}>
          <i>{ICON[c.state]}</i>
          {c.text}
        </div>
      ))}
    </details>
  );
}
