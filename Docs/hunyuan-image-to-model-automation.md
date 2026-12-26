# Hunyuan Global Studio in Navoke

`navoke.hunyuan@0.6.2` provides two workflows:

- `navoke.hunyuan.global.image-to-model`: reference images to textured GLB.
- `navoke.hunyuan.global.inspect`: visible sign-in, page inspection, calibration, and download recovery.

## Generation

```json
{
  "frontImage": "C:\\art\\front.png",
  "backImage": "C:\\art\\rear.png",
  "topImage": "C:\\art\\top.png",
  "topology": "Quads"
}
```

Front and back PNGs are required. Left, right, and top PNGs are optional; their slot
assignments remain fixed when intermediate views are omitted. The workflow checks each
slot's label before uploading. `Quads` is the default; `Triangles` is also supported.
`Original` is rejected before acquiring a browser because retopology is required.

The pipeline generates 50k geometry, performs Low retopology, then uploads all
supplied views again for Image-to-Texture. Each of these three generations must enter
a running state before a completed model is accepted. Ordered completion evidence
gates texture painting, export, and metadata. Both topology modes download a textured
GLB with embedded images.

## Integrated browser

Use a regular Navoke tab to sign in at https://hy3d.tencent.ai. Current integrated-only builds supply the browser settings for generation and inspection. Omit `profileName` and `headless` from CLI inputs. Up to two generation runs use separate tabs with a shared sign-in. Additional runs queue in Navoke. Studio may impose its own account limits. Close inspection sessions through Workflow Lab.

The dedicated generation tab is view-only until Navoke confirms a pause. Use **Pause and interact**, complete the requested action, then **Resume workflow**. Never click Generate during recovery. Verify the active model and account first. Check service history after cancellation or a lost tab. Remote jobs may continue. Resubmission starts over.

### Geometry continuation

Starting with 0.6.0, only a failed run with completed geometry and no attempted retopology can create a one-use recovery record under `.navoke/hunyuan-recovery`. An application crash or cancellation may leave no record. Older evidence cannot safely establish whether a continuation already ran.

For explicit CLI recovery use identical reference files in the same project and profile. Set `completedGeometry` to an object with the source UUID as `runId`, verified Studio thumbnail filename as `thumbnail`, the saved geometry checkpoint’s `modelText` and `referenceUrls`, and `"phase":"geometry","submission":"complete","completedPhases":["geometry"]`. The plugin checks the file hashes, checkpoint and Studio measurements. Manually reconcile the selected model and later work in Studio before resuming. The recovery record is consumed before downstream work. Do not delete or reuse records to force a retry.

## Standalone profiles and sign-in

The following two sections apply only to older Navoke builds with standalone profile support.

Navoke owns a full Chromium persistent context, using Playwright's `chromium` channel
and `headless: true` by default.
The browser binaries installed with Navoke must match its Playwright version.

Profiles are stored inside the project's `.navoke/browser-profiles`, with owner
`navoke.hunyuan` and the selected profile name. Different names isolate accounts.
The user's normal Chrome session is not copied. Run the inspection workflow with
`{"profileName":"default"}`, sign in visibly, then close that session in Workflow Lab
before starting headless generation. The saved session is reused.

Two generation runs share one account context and use separate pages. Each page
captures its own download event, so simultaneous exports have no global download watcher.
A mode change waits for the existing profile cohort to finish; an open standalone visible
inspection session must be closed before a headless run can acquire that profile.

## Standalone manual recovery

Login redirects, expired sessions, and verification prompts trigger a profile-wide
barrier. Navoke waits for current browser operations, saves checkpoints and trace segments,
then reopens the profile visibly. Other jobs cannot automate while recovery is active.
The user completes the check and resumes the run.

Before any upload, successful sign-in can return the cohort to headless mode. After work
has begun, each affected job asks the user to restore its model and stage, and checks
available page/reference evidence. Stage URLs do not identify a model uniquely; the
workflow cannot independently prove that a manually selected asset is the correct one.
That cohort stays visible until it finishes. New headless jobs wait for its release.

A generation checkpoint is saved **before** clicking Generate Now. If that click is
interrupted with an unknown outcome, the workflow fails for inspection rather than
submitting again. A failed recovery stops affected jobs; cancellation of the recovery
leader also fails that recovery. Normal cancellation closes only the cancelled job's page.
Checkpoints support diagnosis and in-memory recovery, not app-crash recovery or restart
from a completed stage. Inspect existing assets before retrying an interrupted run.

Set `headless: false` to run visibly when calibrating selectors or if the site does not
support unattended operation. Verification always remains a human step.

## Inspection and artifacts

Copy a generation run's `sessionId` from its Lab event to inspect its managed page.
Pause the owning run before clicks, fills, selections, uploads, or download recovery.
Inspection supports `queries` of kind `text`, `images`, and `element-state`, plus `actions`
of kind `click`, `hover`, `fill`, and `select`. `image` and `uploadSelector` must be supplied
together. `downloadSelector` captures a download from that page. `closeAfter` closes only
an inspection-owned page; borrowed generation pages remain owned by their run.

Generation registers:

- `prop.glb` and `model-manifest.json`, with actual exported geometry and embedded-image counts.
  `requestedGeometryFaces` describes source generation, not the exported triangle count;
  completed Low retopology is recorded separately. GLB triangulates Quads exports.
- `lab-*.json`, screenshots, and `workflow-lab-session.json` for calibration.
- Standalone Playwright trace segments for participating runs.
- A checkpoint on failure. Optional Lab captures stop when unavailable. Authentication screens are excluded from automatic inspection.

Traces include other jobs sharing the profile and may contain authenticated page content.
They remain local artifacts. Structural GLB validation does not establish visual likeness;
review generated models separately.

## Migration

Update the Navoke runtime before installing this plugin: it needs the managed-browser SDK.
Build with `npm.cmd run build`, then install through `navoke --project <project> plugin-install
<plugin-directory>`. Local updates on the new runtime keep one rollback version. Finish active jobs first. Keep GitHub installations on their reviewed update path.
Remove the retired installed `notmonsters.hunyuan-studio` package too: its exact workflow
IDs otherwise take precedence over compatibility aliases. Inputs using `Original` must
be changed to `Quads` or `Triangles`.

The former `notmonsters.hunyuan-studio` plugin is consolidated into this generic plugin.
Its generation and inspection IDs are hidden compatibility aliases, while the workflow
list exposes only the canonical Navoke IDs. Existing historical runs and artifacts keep
their original provenance. Old inspection inputs using `clientId` need a managed
`sessionId` instead. Retired older OBJ workflows are not aliased to the new GLB schema.

## Verification

Run `npm run typecheck` and `npm test`. The mocked suite covers topology,
view ordering, recovery, cancellation and tracing. Live generation requires
an authenticated profile, real reference images and review of the models.


Run the offline integration from this plugin directory after building both worktrees. Supply an existing textured Studio GLB below 512 MiB and two reference PNG files.

```sh
node tests/integrated.cjs /path/to/Navoke model.glb front.png back.png
```

The test installs the compiled plugin into a temporary Navoke profile and intercepts HTTPS in the integrated browser. It checks two parallel runs and one queued run, verifying three submissions per run and comparing every model with the fixture byte for byte. Set `NAVOKE_TEST_EXECUTABLE` to test a packaged desktop build. The isolated test project stays in `.tmp` for diagnosis.
