import { useEffect, useRef } from "react";
import { V3, glBuild, glDraw } from "../engine/view3d.js";
import { clamp } from "../engine/util.js";

// The game-look 3D view. Its two canvases stay mounted the whole time (the WebGL context belongs to the canvas it was
// made on), and are only shown while the view is on. Drag turns, shift-drag or right-drag pans, the wheel zooms.
export default function View3D({ site, on, labels, cliffPaths, glRef, labelRef }) {
  const drag = useRef(null);

  useEffect(() => {
    V3.canvas = glRef.current;
    V3.labelCanvas = labelRef.current;
    const wheel = e => {
      e.preventDefault();
      V3.dist = clamp(V3.dist * Math.exp(e.deltaY * 0.0012), 60, 4000);
      glDraw();
    };
    const c = glRef.current;
    c.addEventListener("wheel", wheel, { passive: false }); // React's wheel handler is passive: it cannot stop the page scrolling
    const up = () => {
      drag.current = null;
      c.style.cursor = "grab";
    };
    const mv = e => {
      const d = drag.current;
      if (!d || !V3.on) return;
      const dx = e.clientX - d.x,
        dy = e.clientY - d.y;
      d.x = e.clientX;
      d.y = e.clientY;
      if (d.pan) {
        const k = V3.dist / 700,
          co = Math.cos(V3.yaw),
          s = Math.sin(V3.yaw);
        V3.tgt[0] -= (dx * co + dy * s) * k;
        V3.tgt[2] -= (-dx * s + dy * co) * k; // the ground follows the mouse
      } else {
        V3.yaw -= dx * 0.006;
        V3.pitch = clamp(V3.pitch + dy * 0.005, 0.08, 1.5);
      }
      glDraw();
    };
    window.addEventListener("mouseup", up);
    window.addEventListener("mousemove", mv);
    window.addEventListener("resize", glDraw);
    return () => {
      c.removeEventListener("wheel", wheel);
      window.removeEventListener("mouseup", up);
      window.removeEventListener("mousemove", mv);
      window.removeEventListener("resize", glDraw);
    };
  }, [glRef, labelRef]);

  useEffect(() => {
    V3.on = on;
    if (on && site) glBuild(site);
  }, [on, site]);
  useEffect(() => {
    V3.opts = { labels, cliffPaths };
    glDraw();
  }, [labels, cliffPaths]);

  const show = { display: on ? "block" : "none" };
  return (
    <>
      <canvas
        id="gl"
        ref={glRef}
        style={show}
        onContextMenu={e => e.preventDefault()}
        onMouseDown={e => {
          drag.current = { x: e.clientX, y: e.clientY, pan: e.shiftKey || e.button === 2 };
          e.currentTarget.style.cursor = "grabbing";
        }}
      />
      <canvas id="gllabels" ref={labelRef} style={show} />
      {on && <div id="glhelp">drag to turn · shift-drag or right-drag to pan · wheel to zoom</div>}
    </>
  );
}
