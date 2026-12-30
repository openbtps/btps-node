// Mermaid's flowchart tooltips call `selection.transition()`, which d3-transition adds to d3-selection as a side effect of
// being imported. The site's build drops that import as unused, so hovering over a flowchart threw
// "tooltipElem.transition is not a function". Importing it here, before any diagram is drawn, keeps the side effect.
import 'd3-transition';
