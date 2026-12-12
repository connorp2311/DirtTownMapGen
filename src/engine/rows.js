// Recipe rows are written as TOML inline tables (the text that goes into the file). parseRow reads one back into a
// plain object, so the validator and the preview work from exactly what the game will get.
// It reads the subset the generator writes: strings, numbers, booleans, arrays and nested inline tables.

export function parseRow(text) {
  let i = 0;
  const fail = msg => {
    throw new Error(`${msg} at ${i} in row: ${text.slice(0, 120)}`);
  };
  const ws = () => {
    while (i < text.length && /\s/.test(text[i])) i++;
  };
  const value = () => {
    ws();
    const ch = text[i];
    if (ch === '"') {
      let s = "";
      i++;
      while (text[i] !== '"') {
        if (i >= text.length) fail("unclosed string");
        if (text[i] === "\\") {
          const e = text[++i];
          s += e === "n" ? "\n" : e === "t" ? "\t" : e;
        } else s += text[i];
        i++;
      }
      i++;
      return s;
    }
    if (ch === "[") {
      i++;
      const arr = [];
      for (;;) {
        ws();
        if (text[i] === "]") return (i++, arr);
        arr.push(value());
        ws();
        if (text[i] === ",") i++;
        else if (text[i] !== "]") fail("expected , or ]");
      }
    }
    if (ch === "{") return table();
    const m = /^(true|false|[-+]?(?:inf|nan|[0-9][0-9_]*(?:\.[0-9_]+)?(?:[eE][-+]?[0-9]+)?))/.exec(
      text.slice(i, i + 40),
    );
    if (!m) fail("bad value");
    i += m[0].length;
    if (m[0] === "true") return true;
    if (m[0] === "false") return false;
    return Number(m[0].replace(/_/g, "").replace(/^([-+]?)inf$/, "$1Infinity"));
  };
  const table = () => {
    ws();
    if (text[i] !== "{") fail("expected {");
    i++;
    const o = {};
    for (;;) {
      ws();
      if (text[i] === "}") return (i++, o);
      const m = /^[A-Za-z0-9_-]+/.exec(text.slice(i));
      if (!m) fail("expected a key");
      i += m[0].length;
      ws();
      if (text[i] !== "=") fail("expected =");
      i++;
      o[m[0]] = value();
      ws();
      if (text[i] === ",") i++;
      else if (text[i] !== "}") fail("expected , or }");
    }
  };
  const row = table();
  ws();
  if (i !== text.length) fail("trailing text");
  return row;
}

// the site's rows as objects, parsed once and kept on the site
export function rowsOf(site) {
  if (!site.parsedRows) site.parsedRows = site.rows.map(parseRow);
  return site.parsedRows;
}
