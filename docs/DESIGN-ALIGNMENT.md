# OmniRiff design alignment

Figma MCP connectivity was verified on November 30, 2026. No existing OmniRiff Figma file,
Code Connect mapping, or automated token sync is configured in this repository. The current
design references are `BRAND_SPEC.md`, `dashboard/brand.css`, `dashboard/brand.html`, and
`dashboard/DESIGN.md`; all 21 documented color tokens match the CSS definitions.

The public-access update preserves the existing layout, typography, stylesheets, component
hierarchy, and brand assets. Only source initialization, connection behavior, and visibility
of retired password controls change. Live audio/camera capture still requires pressing Start.

The new [OmniRiff — Production UI Figma file](https://www.figma.com/design/iyw4VttKjH2217cHGaDUus?node-id=1-2)
contains a 1512 × 771 desktop capture from the released build at `79977ec`, created with the
official live-page capture workflow. Text, vectors, and frame hierarchy remain editable;
the running app's animations and canvases are represented at the captured moment.
The converter expanded the cards' four small CSS background gradients across the full panels;
that conversion issue was corrected in Figma using the original panel color and 6px corner
decorations. Application styles, layout, and assets were not changed for the capture.
No Figma tokens or assets need to be imported for the application changes in this release.
