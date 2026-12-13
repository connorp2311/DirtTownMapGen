// The tabs that switch between the page's tools.
const TOOLS = [
  ["generate", "Site generator", "Make a new site from settings"],
  ["bake", "Water baker", "Bake the water into a site you already have"],
];

export default function ToolTabs({ tool, onTool }) {
  return (
    <div className="tools" role="tablist" aria-label="Tool">
      {TOOLS.map(([id, label, title]) => (
        <button
          key={id}
          role="tab"
          aria-selected={tool === id}
          className={tool === id ? "on" : ""}
          title={title}
          onClick={() => onTool(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
