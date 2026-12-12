import { useEffect, useRef, useState } from "react";

// Generates the site in a worker whenever the settings change, so the page stays responsive while it works. A newer
// request replaces one still running: the old worker is stopped and a fresh one started.
const newWorker = () => new Worker(new URL("./engine/worker.js", import.meta.url), { type: "module" });

export function useSite(values, spawn) {
  const [state, setState] = useState({ site: null, toml: "", ms: 0, error: "" });
  const [busy, setBusy] = useState(true);
  const worker = useRef(null),
    job = useRef(0),
    running = useRef(false);

  useEffect(() => () => worker.current?.terminate(), []);

  useEffect(() => {
    const id = ++job.current;
    setBusy(true);
    const t = setTimeout(() => {
      if (running.current || !worker.current) {
        worker.current?.terminate();
        worker.current = newWorker();
        worker.current.onmessage = ({ data }) => {
          if (data.id !== job.current) return; // an answer to a request since replaced
          running.current = false;
          setBusy(false);
          setState(
            data.error
              ? s => ({ ...s, error: data.error })
              : { site: data.site, toml: data.toml, ms: data.ms, error: "" },
          );
        };
      }
      running.current = true;
      worker.current.postMessage({ id, values, spawn });
    }, 60);
    return () => clearTimeout(t);
  }, [values, spawn]);

  return { ...state, busy };
}
