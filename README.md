# Navoke Hunyuan

Navoke workflow plugin `navoke.hunyuan` for plugin API 2. Requires Navoke 0.3.0 or later. Upgrade Navoke first and finish any active runs before changing plugin versions. See [generation and inspection](Docs/hunyuan-image-to-model-automation.md).

## Browser choice

Use **Browser** in Navoke to sign in manually. Current Navoke builds use the shared integrated session across projects. Omit `profileName` and `headless` from CLI inputs. On older builds with a browser choice, select **Use the integrated browser**.

## Workflows

- [Prepare references and generate a model](skills/image-to-model.md) with `navoke.hunyuan.global.image-to-model`.
- [Check sign-in or inspect a session](skills/inspect.md) with `navoke.hunyuan.global.inspect`.

On Navoke builds with agent instruction support, `navoke workflow <workflowId>` returns the matching guide for the installed version.

## Install

Open a project in Navoke and paste the public GitHub repository URL into **Plugins**.
Review the source and capabilities before approving. For a local install, use a clean
checkout of this repository and select its root folder in **Plugins**.
The compiled JavaScript is included. Navoke supplies the workflow SDK.

## Development

Use Node.js 22.12 or newer. Run `npm ci`, `npm run typecheck`, `npm run build`
and `npm test`. Keep the plugin ID and workflow IDs stable. For an update,
increase the semantic version in `plugin.json` and synchronize the package and
workflow versions. Rebuild and commit the runtime files in `dist/` to `main`.
Navoke installs from that branch without running npm.

Extracted from Based.Navoke at `4e4f5d9`. See [LICENSE](LICENSE).
