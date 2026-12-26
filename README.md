# Native Extern Subagent

Run **Codex** and **Google Antigravity** as subagents from Claude Code's native Agent panel. Claude stays in charge of the main conversation. Each external agent uses its own official local runtime and signed-in account.

**Windows · Experimental · MIT**  |  [繁體中文使用說明](plugins/native-agents/README.md)  |  [License](LICENSE)

This repository is a community Claude Code plugin marketplace. It is independent of Anthropic, OpenAI and Google.

## Before installing

Use a trusted local project. The plugin starts local processes. **Authorizing Codex lets it run commands, read files and modify the project.** Codex applies its own sandbox and approval policy. Claude does not review each external tool call. Read [Permissions and data](#permissions-and-data) before delegating.

You need a local Windows session in Claude Code with [Mods](https://code.claude.com/docs/en/plugins/mods/overview) enabled, Git, and Node.js on the PATH visible to Claude. Tested with Claude Code 2.1.358 and Node.js 24. Set up the providers you want to use.

| Provider | Setup |
| --- | --- |
| OpenAI Codex | Install the Windows Codex desktop app, sign in with ChatGPT and finish Windows sandbox setup. Open Codex once to populate the local model catalog. |
| Google Antigravity | Install the official Windows CLI in its default location and sign in with Google. Check that `agy models` returns your available models. |

## Install in Claude Code

Run each line separately in a local Claude Code session. Disable any other installation of this plugin first.

```text
/plugin marketplace add cuffuuguu/native-extern-subagent
/plugin install native-extern-subagent@cuffuuguu-plugins
/reload-plugins
/all-agents
```

The model catalog depends on your account and client versions. The plugin reads the Codex model cache and calls `agy models` for the Google catalog. It groups Google reasoning variants and prefers low effort when available. Use the exact names shown by `/all-agents`.

## Try it

Ask Claude to list the available agents without sending an external task.

```text
/native-extern-subagent:delegate List the available external agents and their providers. Do not start a task.
```

Then choose a registered agent and ask for a small independent task. For example, if Luna is listed:

```text
Ask native-extern-subagent:gpt-luna to compute 19 × 27. No tools, files or further delegation. Return the agent's answer and identify any review warnings.
```

During a task, send a follow-up to the same agent ID. After completion, the plugin keeps the original connection available in the same host session. A new agent gets a separate context. Reloading, closing the host session or releasing idle connections ends that continuity.

| Command | Purpose |
| --- | --- |
| `/all-agents` | List registered types, model names and aliases. Unconfirmed built-ins appear separately. |
| `/native-extern-subagent refresh` | Refresh the provider catalogs. |
| `/native-extern-subagent status` | Check active and resumable agents, agent ID suffixes and project authorization. |
| `/codex-steer [suffix] message` | Steer a running Codex task. |
| `/gemini-steer [suffix] message` | Send an update to a running Antigravity task. |
| `/native-extern-subagent authorize` | Review and confirm Codex project access in the current session. |
| `/native-extern-subagent forget` | Clear the remembered grant for future work. Stop active tasks separately. |
| `/native-extern-subagent release` | Close all idle external sessions. |

## Permissions and data

- The task, follow-ups and information gathered by the selected runtime may reach its provider. Claude receives the public response. Keep secrets and unrelated data out of delegated tasks.
- Codex uses the official [App Server](https://learn.chatgpt.com/docs/app-server) over local stdio. The plugin requires the workspace-write sandbox and [Auto-review](https://learn.chatgpt.com/docs/sandboxing/auto-review). Operations already permitted can run without an individual review. The reviewer can approve additional access, including operations outside the sandbox. Restrict work to projects you trust.
- Antigravity uses the official [ACP interface](https://antigravity.google/docs/ide/extensions/acp/) and its own tool permissions. It starts in an empty temporary directory. That directory alone provides no OS-level isolation.
- The plugin stores model catalog data and agent identity markers locally. It does not run a public inference endpoint or manage OAuth tokens. Use your own accounts and follow each provider's terms.
- The task title identifies the external model. The host's native model field can still show Claude. Check the actual changes before relying on a report, especially if a review was unavailable.

## Test locally

From the repository root, run the offline checks with Node.js and the Claude Code CLI.

```powershell
node --test native-agents.test.mjs
claude plugin test plugins/native-agents
claude plugin validate plugins/native-agents
claude plugin validate .claude-plugin/marketplace.json
```

The [detailed guide](plugins/native-agents/README.md) explains opt-in live tests. They use real subscription quota. The Windows-only paths, model catalogs and supported host events may change between releases.
