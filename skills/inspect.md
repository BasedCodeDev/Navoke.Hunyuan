# Inspect Hunyuan Studio

Use this workflow to check sign-in, inspect Studio controls or diagnose a managed generation session without starting another generation.

For a one-off check after manual sign-in, open an inspection tab, collect visible text and close the tab automatically.

```json
{
  "queries": [{ "kind": "text" }],
  "closeAfter": true
}
```

If sign-in or verification is required, have the user complete it in Navoke's Browser. Sending `{}` opens a session that stays available for manual sign-in. Check the summary because inspection can be skipped for privacy. Close an inspection session through Workflow Lab when finished.

To inspect an existing generation, copy `sessionId` from its Lab event. Start with read-only queries. Pause the owning run and confirm the pause before any change, upload or download recovery. Never click Generate during inspection. Leave the borrowed tab under the original run's control.

Review `inspection.json` and any `inspection.png` for the expected Studio controls or job state. Report the relevant finding without disclosing account details. Check Studio history before deciding whether an interrupted job needs further action.
