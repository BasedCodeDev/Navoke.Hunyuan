// Offline cross-repository check. Run after building both worktrees.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createRequire } = require("node:module");
const { pathToFileURL } = require("node:url");
const { setTimeout: delay } = require("node:timers/promises");

async function main() {
  assert.equal(process.argv.length, 6, "Expected Navoke directory, textured GLB, front PNG and back PNG");
  const [core, model, frontImage, backImage] = process.argv.slice(2).map(file => fs.realpathSync(file));
  const { _electron } = createRequire(path.join(core, "package.json"))("playwright");
  const scratch = path.resolve(__dirname, "../.tmp");
  fs.mkdirSync(scratch, { recursive: true });
  const root = fs.mkdtempSync(path.join(scratch, "studio-"));
  const project = path.join(root, "project");
  const plugin = path.join(root, "plugin");
  fs.mkdirSync(project);
  fs.mkdirSync(plugin);
  for (const name of ["dist", "plugin.json", "skills"]) {
    fs.cpSync(path.join(__dirname, "..", name), path.join(plugin, name), { recursive: true });
  }
  const input = path.join(root, "input.json");
  fs.writeFileSync(input, JSON.stringify({ frontImage, backImage, topology: "Triangles", headless: false, profileName: "navoke-integrated" }));
  const cli = (...args) => JSON.parse(execFileSync(process.execPath, [
    path.join(core, "dist/cli/index.js"), "--project", project, ...args
  ], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }));
  const app = await _electron.launch({
    ...(process.env.NAVOKE_TEST_EXECUTABLE ? { executablePath: process.env.NAVOKE_TEST_EXECUTABLE } :
      { args: [path.join(core, "dist/main/main.js")] }),
    env: { ...process.env, NAVOKE_USER_DATA_DIR: path.join(root, "profile") }
  });
  try {
    const page = await app.firstWindow();
    await page.evaluate(async dir => {
      await window.navoke.dismissFirstRunAgentSetup();
      await window.navoke.openProject(dir);
    }, project);
    await page.reload();
    await page.getByRole("button", { name: "Runs", exact: true }).waitFor();
    await app.evaluate(async ({ session, net }, { html, glb }) => {
      const guest = session.fromPartition("persist:navoke-browser");
      guest.protocol.handle("https", request => new URL(request.url).pathname === "/sample.glb"
        ? net.fetch(glb) : new Response(html, { headers: { "Content-Type": "text/html" } }));
      if (!await guest.protocol.isProtocolHandled("https")) throw Error("Offline fixture unavailable");
    }, { html: fs.readFileSync(path.join(__dirname, "studio.html"), "utf8"), glb: pathToFileURL(model).href });
    cli("plugin-install", plugin);
    const manifest = require("../plugin.json");
    const available = cli("workflows").workflows;
    for (const id of manifest.workflows) {
      const guide = fs.readFileSync(path.join(plugin, manifest.agentInstructions[id]), "utf8");
      const summary = guide.split(/\r?\n/).find(line => line.trim() && !line.startsWith("#"));
      const listed = available.find(entry => entry.manifest.id === id);
      assert.deepEqual(listed.agentInstructions, { summary });
      const detail = cli("workflow", id).workflow;
      assert.equal(detail.plugin.version, manifest.version);
      assert.deepEqual(detail.agentInstructions, { summary, markdown: guide });
    }
    const inspectionInput = path.join(root, "inspect.json");
    fs.writeFileSync(inspectionInput, JSON.stringify({
      profileName: "navoke-integrated", queries: [{ kind: "text", selector: "body" }], closeAfter: true
    }));
    const inspection = cli("run", "navoke.hunyuan.global.inspect", "--input", inspectionInput);
    const inspectionId = inspection.run?.id || inspection.runId;
    for (let attempt = 0; ; attempt++) {
      const { run, artifacts } = cli("get", inspectionId).detail;
      if (run.status === "completed") {
        const report = artifacts.find(item => item.name === "inspection.json");
        assert.equal(JSON.parse(fs.readFileSync(report.path, "utf8")).inspection.session.mode, "integrated");
        assert.ok(artifacts.some(item => item.kind === "screenshot" && fs.statSync(item.path).size > 0));
        console.log("Integrated inspection passed");
        break;
      }
      assert.ok(["queued", "running"].includes(run.status), run.error || run.status);
      if (attempt >= 80) throw Error("Inspection timed out");
      await delay(400);
    }
    const ids = Array.from({ length: 3 }, () => {
      const job = cli("run", "navoke.hunyuan.global.image-to-model", "--input", input, "--name", "Offline Studio regression");
      return job.run?.id || job.runId;
    });
    const active = ids.map(id => cli("get", id).detail.run);
    assert.deepEqual(active.map(run => run.status), ["running", "running", "queued"]);
    const files = new Set();
    await Promise.all(ids.map(async id => {
      for (let i = 0; i < 90; i++) {
        const { run, artifacts } = cli("get", id).detail;
        if (["queued", "running"].includes(run.status)) { await delay(1000); continue; }
        assert.equal(run.status, "completed", run.error);
        const file = artifacts.find(item => item.kind === "model");
        assert.ok(file && fs.readFileSync(file.path).equals(fs.readFileSync(model)));
        const log = artifacts.find(item => item.name === "workflow-lab-session.json");
        const phases = JSON.parse(fs.readFileSync(log.path, "utf8")).actionLog
          .filter(item => item.message === "Submitted generation").map(item => item.data.phase).reverse();
        assert.deepEqual(phases, ["geometry", "retopology", "texture"]);
        files.add(file.path);
        return;
      }
      cli("cancel", id);
      throw Error("Offline Studio timed out");
    }));
    assert.equal(files.size, ids.length);
    console.log("Two parallel model workflows and one queued workflow passed");
  } finally {
    await app.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
