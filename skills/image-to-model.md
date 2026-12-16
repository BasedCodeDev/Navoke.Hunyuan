# Generate a textured Hunyuan model

Use this workflow to create a textured GLB from matching reference images or regenerate a model from an orthographic turnaround.

## Prepare the views

1. Reuse suitable references. For regeneration from an existing model, prefer true orthographic renders of that model. Confirm the front direction and use the same pose, camera scale, lighting and framing for each view. A perspective camera aimed straight at the subject still introduces perspective. If you lack a suitable renderer or references, explain the missing step before submitting.
2. If the user wants a turnaround made from artwork, use an authorized image tool. Adapt this prompt to the subject and explain that unseen details are inferred.

   > Create a 2×2 orthographic turnaround of the attached subject. Place front and rear elevations in the top row and left and right elevations in the bottom row. Preserve the design, materials, pose, proportions and visible asymmetries. Keep the subject at the same scale in every panel. Align the baselines. Use a plain white background, clear gutters and no labels, shadows or perspective.

3. Inspect the result. Split a sheet into individual PNGs, one complete view per file. Center each on an equal canvas without stretching or clipping it. Check distinctive features, colors and orientation across views. Resolve a missing or ambiguous front or back before running. Omit unreliable optional views. Never substitute a mirrored front for the rear.

## Submit once

Use absolute paths. Supply both required PNGs. Add `leftImage`, `rightImage` and `topImage` only when available. The plugin accepts individual paths. The preparation prompt, sheet and source mesh are not workflow inputs.

```json
{
  "frontImage": "/project/views/front.png",
  "backImage": "/project/views/back.png",
  "topology": "Quads"
}
```

Use the default `Quads` unless triangles are requested. Both options run retopology. Navoke handles the integrated browser. Check the account and authority to upload these files and spend credits. Run one generation at a time on the shared account. The workflow generates geometry, retopologizes it and paints textures using the supplied views.

Leave login and verification to the user. If a submission is interrupted, check run events and Studio history before any retry. Remote work can continue after cancellation. Do not click Generate during recovery.

## Verify the result

Check the completed run for `prop.glb` and `model-manifest.json`. Verify positive `triangleCount` and `embeddedImages` in the manifest. Report the actual counts and artifact paths. GLB triangulates faces even with Quads selected. When matching an existing model, compare the result to the references in a compatible viewer and flag visible deviations or any checks you could not perform.
