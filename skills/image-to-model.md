# Generate a textured Hunyuan model

Use this workflow to create a textured GLB from matching reference images or regenerate a model from an orthographic turnaround.

## Prepare the views

1. Reuse suitable references. Start with front and back. Include a side only when it reveals useful shape or detail. Add a top view when useful or requested. If a view is explicitly requested, prepare it or explain what is missing.
2. For an existing model, prefer true orthographic renders. Confirm the front direction and match pose, camera scale, lighting and framing. If available, inspect `navoke.model-renderer.render-image` for its external Blender recipe. The plugin's preview camera is perspective. If you lack a suitable renderer or references, explain the missing step before submitting.
3. For artwork, reuse the original for any view it already satisfies. For each missing view, make an independent edit from the **same original** image with an authorized image tool. With Navoke ChatGPT, inspect `navoke.chatgpt.extension-image-prompt-transform` and use the original `image` path for every edit. Never feed a generated view into the next edit. Explain that unseen details are inferred.

   > Using the attached subject as the original design reference, produce one straight-on orthographic rear elevation. Preserve proportions, pose, scale, materials, colors and visible asymmetries. Center the complete subject on plain white. Leave clear margins. No perspective, labels, shadows or extra views.

4. Check landmarks, scale, baseline, colors and orientation across views. If supplied with an existing sheet, split it into individual PNGs. Keep one complete view per equal canvas without stretching or clipping. Convert other formats to PNG. Resolve any missing or ambiguous front or back before running. Never mirror the front to fabricate a rear view. Omit unreliable optional views.

## Submit once

Use absolute paths. Supply both required PNGs. Add `leftImage`, `rightImage` and `topImage` only when available. The plugin accepts individual paths. The preparation prompt, sheet and source mesh are not workflow inputs.

```json
{
  "frontImage": "/project/views/front.png",
  "backImage": "/project/views/back.png",
  "topology": "Quads"
}
```

Use the default `Quads` unless triangles are requested. Both options run retopology. Navoke handles the integrated browser. Check the account and authority to upload these files and spend credits. Navoke can run up to two model workflows in separate tabs. Respect account limits and monitor each run separately. The workflow generates geometry, retopologizes it and paints textures using the supplied views.

Leave login and verification to the user. If a submission is interrupted, check run events and Studio history before any retry. Remote work can continue after cancellation. Do not click Generate during recovery.

## Verify the result

Check the completed run for `prop.glb` and `model-manifest.json`. Verify positive `triangleCount` and `embeddedImages` in the manifest. Report the actual counts and artifact paths. GLB triangulates faces even with Quads selected. When matching an existing model, compare the result to the references in a compatible viewer and flag visible deviations or any checks you could not perform.
