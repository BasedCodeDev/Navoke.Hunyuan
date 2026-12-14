"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createInspectionWorkflow = createInspectionWorkflow;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const studioHelpers_1 = require("./studioHelpers");
const index_1 = require("./index");
function createInspectionWorkflow(sdk) {
    const { z } = sdk.schema;
    const action = z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("click"), selector: z.string().min(1) }),
        z.object({ kind: z.literal("hover"), selector: z.string().min(1) }),
        z.object({ kind: z.literal("fill"), selector: z.string().min(1), value: z.string() }),
        z.object({ kind: z.literal("select"), selector: z.string().min(1), value: z.string().optional(), label: z.string().optional(), index: z.number().int().nonnegative().optional() })
    ]);
    const query = z.object({ kind: z.enum(["text", "images", "element-state"]), selector: z.string().optional() });
    const inputSchema = z.object({
        sessionId: z.string().min(1).optional(), profileName: z.string().trim().regex(/^[\w.-]+$/).default("default"),
        queries: z.array(query).default([]), actions: z.array(action).default([]),
        image: z.string().min(1).optional(), uploadSelector: z.string().min(1).optional(),
        downloadSelector: z.string().min(1).optional(), closeAfter: z.boolean().default(false),
        clientId: z.never({ invalid_type_error: "Extension clientId is retired. Select a managed Playwright sessionId, or omit it to open a visible profile." }).optional()
    }).strict().refine(input => Boolean(input.image) === Boolean(input.uploadSelector), { message: "image and uploadSelector must be supplied together." });
    const outputSchema = z.object({ artifactIds: z.array(z.string()), summary: z.string(), sessionId: z.string() });
    const workflow = {
        manifest: {
            id: "navoke.hunyuan.global.inspect", title: "Hunyuan Studio Sign-in and Inspection",
            aliases: ["notmonsters.hunyuan-studio.inspect"],
            description: "Open a visible Hunyuan profile for sign-in, or inspect a managed session. Pause a generation run before editing its page.",
            category: "hunyuan", version: "0.5.4", concurrency: 1, requiresBrowser: true, targetUrl: index_1.HUNYUAN_GLOBAL_TARGET_URL,
            outputKinds: ["json", "screenshot", "download"], uiCapabilities: ["browser.profile", "browser.integrated"],
            inputFields: [index_1.profileField,
                { name: "sessionId", label: "Managed session (optional)", type: "text", help: "Copy the session ID from the run's Lab event. Leave blank to open a visible profile for sign-in." },
                { name: "queries", label: "Inspection queries", type: "json", defaultValue: [] },
                { name: "actions", label: "Calibration actions", type: "json", defaultValue: [] },
                { name: "image", label: "Upload image (optional)", type: "fileList", fileValue: "single", maxFiles: 1 },
                { name: "uploadSelector", label: "Upload selector (optional)", type: "text" },
                { name: "downloadSelector", label: "Download selector (optional)", type: "text" },
                { name: "closeAfter", label: "Close the inspection page when finished", type: "checkbox", defaultValue: false }
            ]
        }, inputSchema, outputSchema,
        async run(input, ctx) {
            if (!sdk.lab)
                throw new Error("Update and restart Navoke to use managed Hunyuan inspection.");
            if (input.profileName === "navoke-integrated" && !sdk.browser.supportsIntegratedTabs)
                throw new Error("Update Navoke before using integrated tabs.");
            const lab = sdk.lab.forProject(ctx.paths.projectDir);
            const owned = !input.sessionId;
            const sessionId = input.sessionId ?? (await lab.createSession({ mode: "playwright", profileWorkflowId: "navoke.hunyuan", profileName: input.profileName, targetUrl: index_1.HUNYUAN_GLOBAL_TARGET_URL, headless: false, signal: ctx.signal })).id;
            const browser = lab.managedPage(sessionId);
            const artifactIds = [];
            const changeAllowed = () => {
                ctx.signal.throwIfAborted();
                (0, studioHelpers_1.assertStudio)(browser.page.url());
                if (browser.runId && !browser.paused)
                    throw new Error("Pause the owning run before changing its page.");
            };
            const execute = (operation) => browser.paused ? operation(browser.page) : browser.execute(operation);
            try {
                await ctx.step("Inspecting Hunyuan Studio", 20, { sessionId, profileName: browser.profileName });
                await execute(page => page.waitForFunction(() => Boolean(document.body?.innerText.trim()), undefined, { timeout: 30_000 }));
                if ((0, studioHelpers_1.manualActionReason)(await browser.page.locator("body").innerText(), browser.page.url())) {
                    if (!owned || input.closeAfter)
                        throw new Error("Complete sign-in manually in the browser before inspection.");
                    return { artifactIds, sessionId, summary: "Complete sign-in manually in the open tab. Inspection was skipped for privacy." };
                }
                (0, studioHelpers_1.assertStudio)(browser.page.url());
                for (const action of input.actions) {
                    changeAllowed();
                    await execute(async (page) => {
                        const target = page.locator(action.selector).filter({ visible: true });
                        if (action.kind === "click")
                            await target.click();
                        if (action.kind === "hover")
                            await target.hover();
                        if (action.kind === "fill")
                            await target.fill(action.value);
                        if (action.kind === "select")
                            await target.selectOption({ value: action.value, label: action.label, index: action.index });
                    });
                    lab.recordAction(sessionId, `Calibration ${action.kind}`, { selector: action.selector });
                }
                if (input.image && input.uploadSelector) {
                    changeAllowed();
                    await execute(page => { (0, studioHelpers_1.assertStudio)(page.url()); return page.locator(input.uploadSelector).setInputFiles(input.image); });
                    lab.recordAction(sessionId, "Calibration upload", { selector: input.uploadSelector, file: input.image });
                }
                if (input.downloadSelector) {
                    changeAllowed();
                    const file = await execute(async (page) => {
                        (0, studioHelpers_1.assertStudio)(page.url());
                        const [download] = await Promise.all([page.waitForEvent("download", { timeout: 180_000 }), page.locator(input.downloadSelector).filter({ visible: true }).click()]);
                        const destination = node_path_1.default.join(ctx.artifactDir, "inspection-" + node_path_1.default.basename(download.suggestedFilename()).replace(/[^a-zA-Z0-9_.-]/g, "_"));
                        await download.saveAs(destination);
                        return destination;
                    });
                    artifactIds.push((await ctx.addArtifact({ kind: "download", name: node_path_1.default.basename(file), path: file, mimeType: sdk.files.inferMimeType(file) })).id);
                }
                const queries = [];
                for (const query of input.queries) {
                    ctx.signal.throwIfAborted();
                    const result = await execute(async (page) => {
                        (0, studioHelpers_1.assertStudio)(page.url());
                        const target = page.locator(query.selector || (query.kind === "images" ? "img" : "body"));
                        if (query.kind === "text")
                            return { text: await target.innerText() };
                        if (query.kind === "images")
                            return { images: await target.evaluateAll(elements => elements.map(element => ({ src: (element.currentSrc || element.src).split(/[?#]/)[0], alt: element.getAttribute("alt") }))) };
                        return { count: await target.count(), visible: await target.first().isVisible(), text: await target.first().innerText().catch(() => "") };
                    });
                    queries.push({ query, result });
                }
                const file = node_path_1.default.join(ctx.artifactDir, "inspection.json");
                (0, studioHelpers_1.assertStudio)(browser.page.url());
                const { screenshotBase64, ...inspection } = await lab.inspect(sessionId);
                node_fs_1.default.writeFileSync(file, JSON.stringify({ sessionId, inspection, queries }, null, 2));
                artifactIds.push((await ctx.addArtifact({ kind: "json", name: "inspection.json", path: file, mimeType: "application/json" })).id);
                const screenshot = node_path_1.default.join(ctx.artifactDir, "inspection.png");
                if (screenshotBase64)
                    node_fs_1.default.writeFileSync(screenshot, Buffer.from(screenshotBase64, "base64"));
                if (screenshotBase64)
                    artifactIds.push((await ctx.addArtifact({ kind: "screenshot", name: "inspection.png", path: screenshot, mimeType: "image/png" })).id);
                return { artifactIds, sessionId, summary: owned && !input.closeAfter ? "Hunyuan Studio is open. Close the session through Workflow Lab when finished." : "Hunyuan Studio inspection saved." };
            }
            finally {
                if (owned && (input.closeAfter || ctx.signal.aborted))
                    await lab.closeSession(sessionId);
            }
        }
    };
    return workflow;
}
