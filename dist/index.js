"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.profileField = exports.STUDIO_SELECTORS = exports.HUNYUAN_GLOBAL_TARGET_URL = exports.HUNYUAN_GLOBAL_WORKFLOW_ID = void 0;
exports.createWorkflows = createWorkflows;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const studioHelpers_1 = require("./studioHelpers");
const inspection_1 = require("./inspection");
const MAX_MODEL_BYTES = 512 * 1024 * 1024;
exports.HUNYUAN_GLOBAL_WORKFLOW_ID = "navoke.hunyuan.global.image-to-model";
exports.HUNYUAN_GLOBAL_TARGET_URL = "https://hy3d.tencent.ai/studio/creation/prop/geo";
exports.STUDIO_SELECTORS = {
    multiView: "text=/^Multi-View$/", addViews: "text=/^Add Multi-View \\(Min2, Max8\\)$/",
    viewCard: (n) => `[class*="h-[730px]"] > div:nth-child(${n})`,
    faceCount: "text=/^50k$/", generate: "text=/^Generate Now$/",
    retopology: 'a[href="/studio/creation/prop/poly"]', topology: (value) => `text=/^${value}$/`,
    low: "text=/^Low$/", texture: 'a[href="/studio/creation/prop/texture"]', imageToTexture: "text=/^Image-to-Texture/",
    download: 'button:has-text("Download")', exportHover: "*:has(> button.toolbar-button-TCrII)", glb: "text=/^glb$/"
};
exports.profileField = {
    name: "profileName", label: "Browser profile", type: "text", defaultValue: "default",
    help: "Dedicated Hunyuan identity. Sign-in is visible; the profile is saved for future runs."
};
function createWorkflows(sdk) {
    const { z } = sdk.schema;
    const inputSchema = z.object({
        frontImage: z.string().trim().min(1), backImage: z.string().trim().min(1),
        leftImage: z.string().trim().min(1).optional(), rightImage: z.string().trim().min(1).optional(), topImage: z.string().trim().min(1).optional(),
        topology: z.enum(["Quads", "Triangles"], { errorMap: () => ({ message: "Retopology is required. Select Quads or Triangles; Original is no longer supported." }) }).default("Quads"),
        // Explicit CLI recovery only. The project evidence must match before opening Studio.
        completedGeometry: z.object({
            runId: z.string().uuid(), thumbnail: z.string().regex(/^[0-9]+_[a-f0-9]+\.png$/),
            phase: z.literal("geometry"), submission: z.literal("complete"),
            completedPhases: z.tuple([z.literal("geometry")]), modelText: z.string(),
            referenceUrls: z.array(z.string()).min(2)
        }).optional(),
        profileName: z.string().trim().regex(/^[\w.-]+$/).default("default"), headless: z.boolean().default(true)
    }).strict();
    const outputSchema = z.object({ artifactIds: z.array(z.string()), summary: z.string(), checkpoint: z.unknown().optional() });
    const workflow = {
        manifest: {
            id: exports.HUNYUAN_GLOBAL_WORKFLOW_ID, title: "Hunyuan Global Studio Image to 3D Model",
            aliases: ["notmonsters.hunyuan-studio.image-to-model"],
            description: "Generate a textured GLB from front, rear and optional left, right and top references in Navoke or a separate browser.",
            category: "hunyuan", version: "0.6.2", concurrency: 2, requiresBrowser: true,
            targetUrl: exports.HUNYUAN_GLOBAL_TARGET_URL, outputKinds: ["model", "json"], uiCapabilities: ["browser.profile", "browser.integrated"],
            inputFields: [
                ...["front", "back", "left", "right", "top"].map((view) => ({
                    name: `${view}Image`, label: `${view[0].toUpperCase()}${view.slice(1)} reference${["front", "back"].includes(view) ? "" : " (optional)"}`,
                    type: "fileList", fileValue: "single", maxFiles: 1, required: ["front", "back"].includes(view),
                    fileFilters: [{ name: "PNG images", extensions: ["png"] }]
                })),
                { name: "topology", label: "Retopology", type: "select", defaultValue: "Quads", options: ["Quads", "Triangles"].map(value => ({ label: value, value })), help: "Required Low-density retopology before texture painting." },
                exports.profileField,
                { name: "headless", label: "Run headlessly", type: "checkbox", defaultValue: true, help: "Clear to troubleshoot in a visible browser. Sign-in and verification are always visible." }
            ]
        },
        inputSchema, outputSchema,
        async run(input, ctx) {
            input = inputSchema.parse(input);
            if (!sdk.browser?.acquireManagedPage || !sdk.lab)
                throw new Error("Update and restart Navoke before running Hunyuan 0.6.2. The managed browser SDK is required.");
            const views = (0, studioHelpers_1.referenceViews)(input);
            for (const view of views)
                if (!node_fs_1.default.statSync(view.file).isFile())
                    throw new Error(`Reference is not a file: ${view.file}`);
            const integrated = input.profileName === "navoke-integrated";
            if (integrated && !sdk.browser.supportsIntegratedTabs)
                throw new Error("Update Navoke before using integrated tabs.");
            const sourceId = input.completedGeometry?.runId ?? ctx.runId;
            const recoveryDir = node_path_1.default.join(ctx.paths.projectDir, ".navoke", "hunyuan-recovery");
            const recoveryFile = node_path_1.default.join(recoveryDir, sourceId + ".json");
            const hashes = views.map(view => [view.slot, (0, node_crypto_1.createHash)("sha256").update(node_fs_1.default.readFileSync(view.file)).digest("hex")]);
            const evidence = (value) => (0, node_crypto_1.createHash)("sha256").update(JSON.stringify([sourceId, input.profileName, hashes, value.modelText, value.referenceUrls])).digest("hex");
            if (input.completedGeometry && (!node_fs_1.default.existsSync(recoveryFile) || node_fs_1.default.existsSync(recoveryFile + ".used") ||
                node_fs_1.default.readFileSync(recoveryFile, "utf8") !== evidence(input.completedGeometry))) {
                throw new Error("No matching unused geometry checkpoint. Reconcile the asset in Studio before proceeding.");
            }
            const lab = sdk.lab.forProject(ctx.paths.projectDir);
            const artifactIds = [];
            let browser;
            let startedWork = false;
            let manualPaused = false;
            let boundaryPaused = false;
            let pausedMs = 0;
            const checkpoint = { phase: "starting", submission: "none", completedPhases: [], referenceUrls: [], modelText: "", url: exports.HUNYUAN_GLOBAL_TARGET_URL };
            const saveJson = async (name, value) => {
                const file = node_path_1.default.join(ctx.artifactDir, name);
                node_fs_1.default.writeFileSync(file, JSON.stringify(value, null, 2));
                artifactIds.push((await ctx.addArtifact({ kind: "json", name, path: file, mimeType: "application/json" })).id);
            };
            const persist = () => ctx.updateOutput({ artifactIds: [...artifactIds], summary: `Hunyuan ${checkpoint.phase}`, checkpoint: { ...checkpoint, profileName: input.profileName, sessionId: browser?.id } });
            async function manual(message, page) {
                ctx.signal.throwIfAborted();
                manualPaused = true;
                const start = Date.now();
                try {
                    await page.bringToFront();
                    await ctx.waitForManualAction(message, { sessionId: browser?.id, profileName: input.profileName, url: page.url().split(/[?#]/)[0], checkpoint });
                    ctx.signal.throwIfAborted();
                }
                finally {
                    pausedMs += Date.now() - start;
                    manualPaused = false;
                }
            }
            async function recover(page) {
                if (!startedWork)
                    return;
                // Stage URLs are shared by all assets; a human must restore the actual run's model.
                await manual(`Restore this run's Hunyuan model and ${checkpoint.phase} stage in this tab, then Resume. Do not click Generate Now. Compare the saved references and model evidence in the checkpoint.`, page);
                const body = await page.locator("body").innerText();
                if ((0, studioHelpers_1.manualActionReason)(body, page.url()))
                    throw new Error("Hunyuan still requires sign-in or verification.");
                if (checkpoint.submission === "submitting")
                    throw new Error("Generation submission was interrupted and its outcome is uncertain. Inspect the existing model before starting another run; no generation was repeated.");
                if (checkpoint.submission !== "none" && !(0, studioHelpers_1.isModelReady)(body) && !(0, studioHelpers_1.isModelRunning)(body))
                    throw new Error("The restored page does not show the expected model. No generation was repeated.");
                await ctx.event("browser.recovered", "User restored the model and the workflow verified its phase", { checkpoint, sessionId: browser?.id });
            }
            async function text() {
                for (;;) {
                    ctx.signal.throwIfAborted();
                    if (ctx.isPauseRequested()) {
                        const pauseStart = Date.now();
                        boundaryPaused = true;
                        try {
                            await ctx.pauseIfRequested("Hunyuan paused at a browser action boundary", { sessionId: browser.id });
                        }
                        finally {
                            boundaryPaused = false;
                            pausedMs += Date.now() - pauseStart;
                        }
                    }
                    const body = await browser.execute(page => page.locator("body").innerText());
                    const reason = (0, studioHelpers_1.manualActionReason)(body, browser.page.url());
                    if (!reason) {
                        (0, studioHelpers_1.assertStudio)(browser.page.url());
                        return body;
                    }
                    const start = Date.now();
                    const beforePaused = pausedMs;
                    await browser.recoverVisible(async (page) => {
                        do {
                            await manual(reason, page);
                        } while ((0, studioHelpers_1.manualActionReason)(await page.locator("body").innerText(), page.url()));
                    });
                    // Include profile-wide waits, including those initiated by another job.
                    pausedMs = beforePaused + Math.max(0, Date.now() - start);
                }
            }
            let diagnosticsEnabled = true;
            async function capture(label) {
                if (!diagnosticsEnabled)
                    return;
                await text();
                try {
                    // Lab already captures and masks a screenshot. Never duplicate it in JSON.
                    const { screenshotBase64, ...report } = await browser.execute(() => lab.inspect(browser.id));
                    await saveJson("lab-" + label + ".json", report);
                    if (screenshotBase64) {
                        const file = node_path_1.default.join(ctx.artifactDir, label + ".png");
                        node_fs_1.default.writeFileSync(file, Buffer.from(screenshotBase64, "base64"));
                        artifactIds.push((await ctx.addArtifact({ kind: "screenshot", name: node_path_1.default.basename(file), path: file, mimeType: "image/png" })).id);
                    }
                }
                catch {
                    ctx.signal.throwIfAborted();
                    diagnosticsEnabled = false;
                    await ctx.event("browser.diagnostics_unavailable", "Optional capture failed. Continuing with checkpoints only.");
                }
            }
            async function waitFor(check, label, timeoutMs = 180_000) {
                const start = Date.now();
                const initialPaused = pausedMs;
                while (Date.now() - start - (pausedMs - initialPaused) < timeoutMs) {
                    ctx.signal.throwIfAborted();
                    const recoveryStart = Date.now();
                    if (browser.paused) {
                        await browser.execute(async () => undefined);
                        pausedMs += Date.now() - recoveryStart;
                    }
                    if (await check())
                        return;
                    await (0, studioHelpers_1.abortableDelay)(2_000, ctx.signal);
                }
                throw new Error(`Timed out: ${label}`);
            }
            const state = (selector) => browser.execute(async (page) => {
                const matches = page.locator(selector);
                const count = await matches.count();
                const visible = matches.filter({ visible: true });
                return { count, visible: await visible.count() > 0, text: count ? await (await visible.count() ? visible.first() : matches.first()).innerText() : "" };
            });
            const images = () => browser.execute(page => page.locator("img").evaluateAll(elements => elements.map(image => ({ src: image.currentSrc || image.src }))));
            async function click(selector) {
                await text();
                await browser.execute(page => { (0, studioHelpers_1.assertStudio)(page.url()); return page.locator(selector).filter({ visible: true }).click(); });
                lab.recordAction(browser.id, `Clicked ${selector}`, { kind: "click", selector });
            }
            async function uploadViews() {
                startedWork = true;
                await persist();
                await click(exports.STUDIO_SELECTORS.multiView);
                await click(exports.STUDIO_SELECTORS.addViews);
                for (const view of views) {
                    const selector = exports.STUDIO_SELECTORS.viewCard(view.slot);
                    // The portal can still be mounting or hidden when the opening click resolves.
                    await waitFor(async () => {
                        await text();
                        const card = await state(selector);
                        if (!card.visible || !card.text.trim())
                            return false;
                        if (card.count !== 1 || !card.text.includes(view.label))
                            throw new Error(`Unexpected multiview slot layout for ${view.label}.`);
                        return true;
                    }, `show ${view.label} upload slot`, 30_000);
                    await text();
                    await browser.execute(page => { (0, studioHelpers_1.assertStudio)(page.url()); return page.locator(selector + " input[type=file]").setInputFiles(view.file); });
                    lab.recordAction(browser.id, `Attached ${view.label}`, { kind: "attach-file", selector, filePaths: [view.file] });
                    await waitFor(async () => {
                        await text();
                        const result = await state(selector);
                        if (/failed|unsupported/i.test(result.text))
                            throw new Error(`Reference rejected: ${view.label}; ${result.text}`);
                        return result.count === 1 && !result.text.includes(view.label) && !/Uploading|Loading|Detecting/i.test(result.text);
                    }, `accept ${view.label}`);
                }
            }
            async function generate(label, phase, progress) {
                checkpoint.phase = phase;
                checkpoint.submission = "none";
                await ctx.step(label, progress);
                await capture(`before-${progress}`);
                const beforeSubmit = (0, studioHelpers_1.currentModelText)(await text());
                if (/Generating|Queuing/.test(beforeSubmit)) {
                    throw new Error("Studio already shows a submission in progress. No new generation was submitted.");
                }
                checkpoint.url = browser.page.url().split(/[?#]/)[0];
                checkpoint.submission = "submitting";
                await persist();
                // Do not retry this click: the server may have accepted it even if the browser disconnects.
                await browser.execute(page => { (0, studioHelpers_1.assertStudio)(page.url()); return page.locator(exports.STUDIO_SELECTORS.generate).filter({ visible: true }).click(); });
                lab.recordAction(browser.id, "Submitted generation", { phase });
                checkpoint.submission = "submitted";
                await persist();
                await waitFor(async () => {
                    const body = await text();
                    const failure = (0, studioHelpers_1.modelFailure)(body);
                    if (failure)
                        throw new Error(`${label} reported: ${failure}`);
                    // Studio can open on another job's live percentage. Require a new
                    // submission indicator in that case, even if its percentage changes.
                    if ((0, studioHelpers_1.isModelRunning)(beforeSubmit)) {
                        return /Generating|Queuing/.test((0, studioHelpers_1.currentModelText)(body));
                    }
                    return (0, studioHelpers_1.isModelRunning)(body);
                }, `${label} start`, 60_000);
                await capture(`running-${progress}`);
                await waitFor(async () => {
                    const body = await text();
                    const failure = (0, studioHelpers_1.modelFailure)(body);
                    if (failure)
                        throw new Error(`${label} reported: ${failure}`);
                    checkpoint.modelText = (0, studioHelpers_1.currentModelText)(body).slice(0, 8000);
                    return (0, studioHelpers_1.isModelReady)(body) && (await state(exports.STUDIO_SELECTORS.download)).visible;
                }, `${label} completion`, 1_800_000);
                checkpoint.submission = "complete";
                checkpoint.completedPhases.push(phase);
                await persist();
                await capture(`complete-${progress}`);
            }
            try {
                await ctx.step("Opening Hunyuan Studio", 1, { profileName: input.profileName, headless: input.headless });
                browser = await sdk.browser.acquireManagedPage({
                    backend: integrated ? "integrated" : "playwright", maxDownloadBytes: MAX_MODEL_BYTES,
                    paths: ctx.paths, workflowId: "navoke.hunyuan", profileName: input.profileName, headless: input.headless,
                    url: exports.HUNYUAN_GLOBAL_TARGET_URL, signal: ctx.signal, artifactDir: ctx.artifactDir, runId: ctx.runId,
                    isPaused: () => manualPaused || boundaryPaused, hasWork: () => startedWork,
                    beforeRestart: async () => { await persist(); await saveJson("browser-recovery.json", checkpoint); },
                    afterRestart: recover,
                    onTrace: async (file) => { artifactIds.push((await ctx.addArtifact({ kind: "trace", name: node_path_1.default.basename(file), path: file, mimeType: "application/zip", metadata: { sharedProfile: input.profileName } })).id); }
                });
                lab.attachManagedPage(browser);
                await ctx.event("lab.session", "Hunyuan page is available in Workflow Lab", { sessionId: browser.id, profileName: input.profileName, headless: browser.headless });
                await waitFor(async () => /Image to Geometry/.test(await text()), "Studio ready");
                await capture("studio-ready");
                const prior = input.completedGeometry;
                if (prior) {
                    const counts = (body) => (0, studioHelpers_1.currentModelText)(body).match(/Model Face Count[^0-9]*(\d+)\s+Vertex Count\s+(\d+)/);
                    const expected = counts(prior.modelText);
                    if (!expected || expected[1] !== "50000")
                        throw new Error("Missing completed geometry measurements.");
                    startedWork = true;
                    await ctx.step("Restoring completed geometry", 25, { sourceRun: prior.runId });
                    await click(`img[src*="/${prior.thumbnail}"]`);
                    await waitFor(async () => {
                        const body = await text();
                        const actual = counts(body);
                        return (0, studioHelpers_1.isModelReady)(body) && actual?.[1] === expected[1] && actual[2] === expected[2] &&
                            /Running Nodes\s+Geometry Generation\s+Download/.test((0, studioHelpers_1.currentModelText)(body));
                    }, "verify saved geometry before retopology", 30000);
                    await manual("Verify this is the original model and account. Check Studio history for later submissions. Cancel if uncertain. Resume authorizes retopology.", browser.page);
                    const confirmed = await text();
                    if (counts(confirmed)?.[2] !== expected[2] || counts(confirmed)?.[1] !== expected[1] ||
                        !(0, studioHelpers_1.isModelReady)(confirmed) || !/Running Nodes\s+Geometry Generation\s+Download/.test((0, studioHelpers_1.currentModelText)(confirmed))) {
                        throw new Error("Restored geometry changed. No generation was submitted.");
                    }
                    node_fs_1.default.writeFileSync(recoveryFile + ".used", ctx.runId, { flag: "wx", mode: 0o600 });
                    checkpoint.completedPhases.push("geometry");
                    checkpoint.referenceUrls = prior.referenceUrls;
                    checkpoint.modelText = prior.modelText;
                    await ctx.event("geometry.restored", "Verified saved geometry without resubmission", { sourceRun: prior.runId, thumbnail: prior.thumbnail });
                }
                else {
                    checkpoint.phase = "upload-geometry";
                    await ctx.step("Uploading reference views", 10);
                    await uploadViews();
                    checkpoint.referenceUrls = (0, studioHelpers_1.referenceUrls)(await images());
                    await click(exports.STUDIO_SELECTORS.faceCount);
                    await generate("Generating 50k prop geometry", "geometry", 25);
                }
                checkpoint.phase = "prepare-retopology";
                checkpoint.submission = "none";
                await persist();
                await click(exports.STUDIO_SELECTORS.retopology);
                await click(exports.STUDIO_SELECTORS.topology(input.topology));
                await click(exports.STUDIO_SELECTORS.low);
                await generate(`Generating ${input.topology.toLowerCase()} retopology`, "retopology", 50);
                (0, studioHelpers_1.requireCompletedPhases)(checkpoint.completedPhases, ["geometry", "retopology"]);
                await ctx.event("retopology.completed", "Low-density retopology completed", { type: input.topology, density: "Low", completed: true });
                checkpoint.phase = "prepare-texture";
                checkpoint.submission = "none";
                await persist();
                await click(exports.STUDIO_SELECTORS.texture);
                await click(exports.STUDIO_SELECTORS.imageToTexture);
                checkpoint.phase = "upload-texture";
                checkpoint.submission = "none";
                await uploadViews();
                await generate("Painting reference textures", "texture", 75);
                (0, studioHelpers_1.requireCompletedPhases)(checkpoint.completedPhases, ["geometry", "retopology", "texture"]);
                checkpoint.phase = "export";
                await persist();
                await ctx.step("Downloading textured GLB", 95);
                await text();
                await browser.execute(page => page.locator(exports.STUDIO_SELECTORS.exportHover).filter({ visible: true }).hover());
                await capture("export-menu");
                const modelPath = node_path_1.default.join(ctx.artifactDir, "prop.glb");
                await browser.execute(async (page) => {
                    (0, studioHelpers_1.assertStudio)(page.url());
                    const [download] = await Promise.all([
                        page.waitForEvent("download", { timeout: 180_000 }),
                        page.locator(exports.STUDIO_SELECTORS.glb).filter({ visible: true }).click()
                    ]);
                    (0, studioHelpers_1.assertStudio)(page.url());
                    await download.saveAs(modelPath + ".part");
                    ctx.signal.throwIfAborted();
                });
                const partial = modelPath + ".part";
                if (node_fs_1.default.statSync(partial).size > MAX_MODEL_BYTES)
                    throw new Error("GLB exceeds the 512 MiB inspection limit.");
                const metadata = (0, studioHelpers_1.modelMetadata)(input, node_fs_1.default.readFileSync(partial), checkpoint.completedPhases);
                node_fs_1.default.renameSync(partial, modelPath);
                artifactIds.push((await ctx.addArtifact({ kind: "model", name: "prop.glb", path: modelPath, mimeType: "model/gltf-binary", metadata })).id);
                await saveJson("model-manifest.json", metadata);
                checkpoint.phase = "complete";
            }
            catch (error) {
                await node_fs_1.default.promises.rm(node_path_1.default.join(ctx.artifactDir, "prop.glb.part"), { force: true }).catch(() => undefined);
                // Never inspect or screenshot a failure page. It may be a verification challenge.
                await saveJson("last-ui-state.json", { checkpoint }).catch(() => undefined);
                if (!ctx.signal.aborted && !input.completedGeometry && checkpoint.completedPhases.length === 1 &&
                    (checkpoint.phase === "geometry" && checkpoint.submission === "complete" ||
                        checkpoint.phase === "prepare-retopology" && checkpoint.submission === "none" ||
                        checkpoint.phase === "retopology" && checkpoint.submission === "none")) {
                    // Only a failed, pre-retopology run may issue a one-use continuation.
                    try {
                        node_fs_1.default.mkdirSync(recoveryDir, { recursive: true });
                        node_fs_1.default.writeFileSync(recoveryFile, evidence(checkpoint), { flag: "wx", mode: 0o600 });
                    }
                    catch { /* Missing evidence must disable recovery, preserving the original failure. */ }
                }
                await persist().catch(() => undefined);
                throw error;
            }
            finally {
                if (browser) {
                    try {
                        await saveJson("workflow-lab-session.json", lab.getSession(browser.id));
                    }
                    catch { /* Attachment may have failed. */ }
                    try {
                        await browser.close();
                    }
                    finally {
                        try {
                            lab.detachManagedPage(browser.id);
                        }
                        catch { /* Attachment may have failed. */ }
                    }
                }
            }
            await ctx.step("Hunyuan Global Studio completed", 100);
            return { artifactIds, summary: "Textured GLB exported from Hunyuan Studio.", checkpoint };
        }
    };
    return [workflow, (0, inspection_1.createInspectionWorkflow)(sdk)];
}
