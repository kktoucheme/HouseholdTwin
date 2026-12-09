# ReplicaCAD attribution and conflicting release notices

Dataset: Meta / Facebook Research ReplicaCAD v1.6. Source: https://huggingface.co/datasets/ai-habitat/ReplicaCAD_dataset/tree/v1.6

License status: **conflicting release notices: README CC-BY-4.0; bundled LICENSE CC-BY-NC-4.0; retain both, research/noncommercial scope**.

The same downloaded release contains two different statements: README.md declares CC-BY-4.0; LICENSE.txt begins with CC BY-NC 4.0 and includes a NonCommercial condition. Both original files are retained verbatim beside this document. This project does not resolve that contradiction or assert that the assets are cleared for commercial use. The present workflow is local research/noncommercial use.

- `assets/replicacad/README.md`: CC-BY-4.0; SHA-256 `69657c6f9153899ac3d4430ee39cef7a5547497852d694e3029424025a40107a`.
- `assets/replicacad/LICENSE.txt`: CC-BY-NC-4.0; SHA-256 `25940e79f7b3bce9419a98bd862c75d35d589c2c560165876340b5245ff7f036`.

Changes to assets: Y-up to Z-up rotation, recorded affine size fitting, GLB to OBJ/PNG conversion, render UV/base-color texture retention, and use of released convex decompositions. Mass, inertia and friction are simulation priors.

The original source GLB hashes remain in each asset.json. The license correction changes provenance fields and OBJ comments only; it changes no geometry or physics.
