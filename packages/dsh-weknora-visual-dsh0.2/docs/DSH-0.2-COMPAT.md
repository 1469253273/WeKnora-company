# DSH 0.2.x compatibility notes

This package is the community `dsh-weknora-visual` 0.6.0 compatibility line
(upstream commit `c8db0a7`, the parent of the upstream DSH 0.3.0 adaptation
commit `c96a200`).

The executable source is unchanged from that compatibility line. This copy
only sets the package version to `0.6.0-dsh0.2`, declares
`engines.dsh: ^0.2.2-rc.5` (which also excludes all 0.3.0 pre-releases),
includes the preview docs in the npm
package, and documents the DSH 0.2.x install path.

Verified on macOS with Node 24.21.0:

- DSH 0.2.2-rc.5: the WeKnora sidebar entry, the WeKnora knowledge-base
  workbench, and the **Settings → WeKnora 知识库** page all render.
- DSH 0.2.3-alpha.4: the WeKnora sidebar entry renders after first-run dialogs.
- The package's 34 Node tests pass.
- A fresh DSH 0.2.2-rc.5 profile can install the packaged `.tgz` with
  `dsh plugin --profile web add <file>` and load the plugin without the
  missing-dependency error that a plain directory link may produce.

DSH 0.3.0 and later changed the browser connection admission contract; use
upstream `dsh-weknora-visual` 0.7.x there instead of this compatibility line.
