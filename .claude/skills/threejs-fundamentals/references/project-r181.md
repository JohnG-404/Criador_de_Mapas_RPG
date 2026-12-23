# Using these skills with three.js r181

This project has `three` 0.181 (check `package-lock.json`). The `threejs-*` skills were written for r188. Everything below was checked against the installed 0.181.0 package. When three is upgraded, check this file again and delete what no longer applies.

## Project conventions

- Import from `three` by name and addons from `three/examples/jsm/...`, as the existing files do. `three/addons/...` resolves to the same files; don't rewrite imports for it.
- Both 3D parts use `WebGLRenderer`. Ignore the WebGPU and TSL sections. React Three Fiber is not used.
- `src/render3d/View3D.ts` renders on demand (`dirty`) and updates shadows only after a rebuild (`shadowMap.autoUpdate = false`). Keep that instead of rendering every frame.

## Advice that is wrong on r181

| The skills say | On r181 |
| --- | --- |
| `PCFSoftShadowMap` is deprecated, use `PCFShadowMap` | Not deprecated: it is a separate, softer filter and `View3D.ts` uses it. Keep it. It ignores `shadow.radius`; `PCFShadowMap` uses it. |
| `Clock` is deprecated | It still works without a warning. `Timer` is also exported from `three`. |
| `DRACOLoader` and `KTX2Loader` find their decoders by themselves | They don't. Call `setDecoderPath()` / `setTranscoderPath()` with files served by the app, copied from `three/examples/jsm/libs/draco/` and `libs/basis/` of the installed version. |
| `SSAOPass`, `SAOPass`, `GTAOPass`, `SSRPass` and `TAARenderPass` were removed | They still exist in `postprocessing/`. |
| `LightProbe` and `LightProbeGenerator` were replaced by probe grids | They still work, and the probe data is in `lightProbe.sh`. |
| `iblIrradiance` was removed from the shader chunks | It is still there. |
| `RenderPipeline` | It is still called `PostProcessing` (WebGPU only). |

## Not in r181

Don't use these; they fail or do nothing:

- Lights: `SunLight`, `SunLightNode`, `LightProbeGrid`, `LightProbeGridWebGL`, `ClusteredLighting`, `DynamicLighting`.
- Renderer: `renderer.setEffects()` and `outputBufferType` (use `EffectComposer` with `OutputPass`), `GPUTimer`, `WebGLNodesHandler`.
- Objects and materials: `mesh.pivot` (use a parent `Group`), `retroreflectivity`, `HTMLTexture`, `InterpolateBezier`.
- Loaders: `SPLATLoader`, `SPZLoader`, `KSPLATLoader`, `GaussianSplatPLYLoader`, `GaussianSplat`.
