# OmniRiff design alignment

Figma MCP connectivity was verified on November 30, 2026. No existing OmniRiff Figma file,
Code Connect mapping, or automated token sync is configured in this repository. The current
design references are `BRAND_SPEC.md`, `dashboard/brand.css`, `dashboard/brand.html`, and
`dashboard/DESIGN.md`; all 21 documented color tokens match the CSS definitions.

The public-access update preserves the existing layout, typography, stylesheets, component
hierarchy, and brand assets. Only source initialization, connection behavior, and visibility
of retired password controls change. Live audio/camera capture still requires pressing Start.

John requested a new Figma file captured from the running app after deployment. Use the
official Figma capture workflow to preserve the current UI rather than redesigning it.
No Figma tokens or assets need to be imported for the application changes in this release.
