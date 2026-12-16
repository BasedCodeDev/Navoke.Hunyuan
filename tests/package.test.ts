import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { z } from "zod";
import type { WorkflowDefinition } from "../src/sdkTypes";

it("loads the consolidated headless Hunyuan workflows", () => {
  const plugin = require("../plugin.json");
  const definitions = require("../" + plugin.entrypoint).createWorkflows({ schema: { z }, browser: {}, files: {} });
  const registrations: { definition: WorkflowDefinition }[] = definitions.map((definition: WorkflowDefinition) => ({ definition }));
  expect(definitions.map((workflow: WorkflowDefinition) => workflow.manifest.id)).toEqual(plugin.workflows);
  for (const workflow of definitions) expect(workflow.manifest.version).toBe(plugin.version);
  expect(plugin.version).toBe(require("../package.json").version);
  expect(plugin).toMatchObject({
    id: "navoke.hunyuan",
    pluginApiVersion: "2"
  });
  expect(registrations.map((registration) => registration.definition.manifest.id)).toEqual([
    "navoke.hunyuan.global.image-to-model", "navoke.hunyuan.global.inspect"
  ]);
  const workflow = registrations
    .find((registration) => registration.definition.manifest.id === "navoke.hunyuan.global.image-to-model")!.definition;
  expect(workflow.manifest).toMatchObject({
    version: "0.6.1",
    targetUrl: "https://hy3d.tencent.ai/studio/creation/prop/geo",
    title: "Hunyuan Global Studio Image to 3D Model",
    requiresBrowser: true,
    outputKinds: ["model", "json"],
    concurrency: 3
  });
  expect(workflow.manifest.inputFields.map((field) => field.name)).toEqual(["frontImage", "backImage", "leftImage", "rightImage", "topImage", "topology", "profileName", "headless"]);
  expect(plugin.capabilities).toContain("browser");
  const registry = new Map();
  for (const registration of registrations) {
    const { id, aliases = [] } = registration.definition.manifest;
    for (const key of [id, ...aliases]) registry.set(key, registration);
  }
  expect(registry.get("notmonsters.hunyuan-studio.image-to-model")).toBe(registry.get("navoke.hunyuan.global.image-to-model"));
  expect(registry.get("notmonsters.hunyuan-studio.inspect")).toBe(registry.get("navoke.hunyuan.global.inspect"));
  expect(registry.get("notmonsters.hunyuan-studio.image-to-model")!.definition.inputSchema.safeParse({
    frontImage: "C:\\tmp\\front.png", backImage: "C:\\tmp\\back.png", topology: "Original"
  }).success).toBe(false);
  expect(workflow.inputSchema.safeParse({ frontImage: "C:\\tmp\\front.png" }).success).toBe(false);
  const parsed = workflow.inputSchema.safeParse({
    frontImage: "C:\\tmp\\front.png",
    backImage: "C:\\tmp\\back.png"
  });
  expect(parsed.success).toBe(true);
  if (!parsed.success) throw new Error("Expected Hunyuan input defaults to parse.");
  expect(parsed.data).toMatchObject({
    topology: "Quads"
  });
  expect(parsed.data).not.toHaveProperty("retopologyType");
  expect(parsed.data).not.toHaveProperty("generateTexture");
  expect(parsed.data).not.toHaveProperty("autoRig");
});

it("ships guidance with valid example inputs for both workflows", () => {
  const plugin = require("../plugin.json");
  const workflows: WorkflowDefinition[] = require("../" + plugin.entrypoint).createWorkflows({ schema: { z } });
  expect(Object.keys(plugin.agentInstructions).sort()).toEqual([...plugin.workflows].sort());
  for (const workflow of workflows) {
    const file = plugin.agentInstructions[workflow.manifest.id];
    const guide = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    const example = guide.match(/```json\s+([\s\S]+?)```/);
    expect(example, file).toBeTruthy();
    expect(workflow.inputSchema.safeParse(JSON.parse(example![1])).success, file).toBe(true);
    if (workflow.manifest.id.endsWith("image-to-model")) expect(guide).toContain("orthographic turnaround");
  }
});
