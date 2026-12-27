# Native Extern Subagent

Run **Codex** and **Google Antigravity** as subagents from Claude Code's native Agent panel. Claude stays in charge of the main conversation. Each external agent uses its own official local runtime and signed-in account.

**Windows + Linux · Experimental · v0.13.5 · MIT**  |  [繁體中文使用說明](plugins/native-agents/README.md)  |  [License](LICENSE)

> [!IMPORTANT]
> **Set Codex speed before your first Codex task in every new Claude session.** For standard speed, enter `/codex-speed default`. Without a selection, the plugin inherits your Codex settings, which may already enable acceleration.
>
> `/codex-speed` alone only lists supported options. Choose `/codex-speed fast` or `/codex-speed ultrafast` only if supported and intended. Acceleration may use more of your allowance. To explicitly keep your Codex settings, enter `/codex-speed inherit`.

This repository is a community Claude Code plugin marketplace. It is independent of Anthropic, OpenAI and Google.

## Linux and WSL 2 setup

Run the Claude Code CLI in a Linux terminal, including inside WSL 2. A WSL session opened from the Windows Claude Desktop Code tab [does not load plugins](https://code.claude.com/docs/en/plugins/mods/overview#where-mods-run). Use the Linux editions of the tools. Sign in separately inside Linux.

Install Git, Node.js (tested with v24), [Claude Code](https://code.claude.com/docs/en/setup) and the CLI for each provider you want. Use a trusted PATH that includes `node`, `codex` and/or `agy`. Absolute Linux PATH entries and `~/.local/bin` are searched for providers. Relative paths and WSL drive paths like `/mnt/c/` are excluded from that search.

- **Codex** — [sign in with ChatGPT](https://learn.chatgpt.com/docs/auth) using `codex login`. Start Codex once to populate its model catalog. The plugin looks for `models_cache.json` in an absolute `CODEX_HOME` or `~/.codex`. Check `codex sandbox -- /usr/bin/true` in Linux. Install your distribution's `bubblewrap` package as recommended in the [sandbox guide](https://learn.chatgpt.com/docs/sandboxing). If the preflight fails, the agent stops.
- **Gemini** — install the [official Linux Antigravity CLI](https://antigravity.google/docs/getting-started/?tab=cli) on a supported glibc distribution. Run `agy login` and `agy models`. Workspace access still requires a separate grant and the agy terminal sandbox. Auto depends on the OS and account.
- **Windows** — the Windows desktop Codex executable and its Windows sandbox checks remain in use.

See [Install in Claude Code](#install-in-claude-code) for the same marketplace commands on both platforms.

**Validation scope.** Tested the Linux CLI and sandbox startup in Ubuntu 24.04 on WSL 2, with Claude Code 2.1.358, Codex 0.180.0, agy 1.6.4 and Node 24. The Linux tests use simulated provider responses to verify the wire protocol. No signed-in Linux inference or accelerated billing was tested.

## Choose reasoning effort per agent

Run `/all-agents` to see the levels for each model. Ask Claude to set the native [Agent effort](https://code.claude.com/docs/en/sub-agents#choose-an-effort-level) separately on each call. For example, when both models and levels appear in your list, try this.

> Ask Luna at medium effort and Helium at high effort to compute 19 × 27 independently. Use no tools or files. Compare the two reports.

Claude passes `effort` alongside `subagent_type`. The plugin lists only levels shared by the model catalog and Agent (`low`, `medium`, `high`, `xhigh`, `max`). A specific unavailable level stops the task. Update stale provider catalogs and run `/native-extern-subagent refresh`. Higher effort can increase time and usage. The selection stays with the child across steering and resumption. Start a new child to change it.

Codex receives the request through [turn/start](https://learn.chatgpt.com/docs/app-server). Gemini uses the exact variant from `agy models` and checks the model and, where separate, `thought_level` via [ACP](https://antigravity.google/docs/ide/extensions/acp/). Omit effort to preserve the previous defaults. Luna prefers low when listed, other Codex models use Codex settings, and agy prefers low where available. The plugin ignores inherited parent effort. Speed is independent.

## Follow a child in Background tasks

Open the child's native task in Claude. When Codex finishes a public commentary message or Gemini moves from public text to a tool, the plugin ends that display step and continues reading the same provider process. Updates arrive one message at a time. A final-only answer has no interim text. Check the running task row or `/native-extern-subagent status` for recent public text.

The local read-only `mcp__native-extern-subagent__progress` tool acknowledges each step. It accepts no arguments, runs no commands, grants no permissions and sends no input to the provider. Some clients count receipts as tool calls or display them in expanded views. Hosts that do not support this tool or buffer the transcript may show some updates only at the end.

Routine command events, raw terminal output and private reasoning stay out of the conversation. Permission prompts, steering acknowledgements and fatal errors remain visible. Claude controls the built-in **Model** field. It can show the host model. The task title identifies the external route and requested effort.

## Updates and connectivity

Claude handles updates through the marketplace. Wait for active work and any follow-ups to finish **before updating or reloading**. A host can pick up an on-disk update without a manual reload, closing provider connections. If a worker stops unexpectedly, verify the project state before launching another task. Status warns about untested Claude Code versions. Changes to the Mods interface can require a plugin update.

The Codex bridge stops waiting after 15 minutes without a turn event. A silent build may still time out. Check for partial changes before retrying.

For managed networks, set `NATIVE_EXTERN_NETWORK_ENV=1` in a trusted environment before launching Claude to let both CLIs inherit `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY` and an absolute `SSL_CERT_FILE` path. Only HTTP(S) proxy origins without credentials, paths or query parameters are accepted. Use only trusted proxies and CA files. Support varies by CLI.

## Codex speed

Use these commands in the local Claude Code session. The setting applies to the next Codex task or resumed turn in this session. Running turns, Gemini, Claude, reasoning effort and global settings are unchanged.

| Command | Effect |
| --- | --- |
| `/codex-speed` | Show the selection and models that advertise Fast and Ultrafast. |
| `/codex-speed fast` | Request Fast for subsequent Codex turns. |
| `/codex-speed ultrafast` | Request Ultrafast when supported. |
| `/codex-speed default` | Explicitly request standard speed. |
| `/codex-speed inherit` | Use the Codex thread default again. This is the initial setting. |

Accelerated modes may consume more of your plan. They are separate from reasoning effort, including Ultra. The plugin uses the [App Server per-turn tier](https://learn.chatgpt.com/docs/app-server) and checks the model catalog and managed requirements. An unsupported choice can block the requested task. Switch to `default` or `inherit` and try a supported task. Refresh stale metadata with `/native-extern-subagent refresh` after updating the catalog in Codex. A tier request does not guarantee a particular latency, availability or cost.

## Before installing

**Gemini can run commands and change files in the current project.** Codex and Gemini require separate project consent. Each uses its own official runtime and permission rules. Only delegate in trusted projects that you may share with the selected provider. Read [Permissions and data](#permissions-and-data) and [Provider terms and account risk](#provider-terms-and-account-risk) before use.

You need a local session in Claude Code with [Mods](https://code.claude.com/docs/en/plugins/mods/overview) enabled, Git, and Node.js on the PATH visible to Claude. Tested with Claude Code 2.1.358 and Node.js 24. Set up the providers you want to use.

| Provider | Setup |
| --- | --- |
| OpenAI Codex | On Windows, install the Codex desktop app. [Sign in with ChatGPT](https://learn.chatgpt.com/docs/auth) in Codex and complete Windows sandbox setup. This plugin starts the bundled Codex executable. On Linux, use the native Codex CLI instead. |
| Google Antigravity | Install the [official agy CLI](https://antigravity.google/docs/ide/extensions/acp/) in its default Windows location or on your Linux PATH. Run `agy login` with Google, then check `agy login --status` and `agy models`. The separate Gemini CLI is not used. |

Claude sign-in does not sign you into either provider. Only set up the provider you use. No API key is required. An expired login must be renewed in the official client. A listed model may still be unavailable due to plan, region, permissions or quota. Each service can count its own usage, including Claude for coordination and summaries.

### Prompts, warnings and limits

| What you see | What to do |
| --- | --- |
| A project access prompt or an agy tool approval | Check the path, requested action and data scope. Decline anything unexpected. Remembering a project grant does not approve every tool action. |
| Claude reports “The server-side auto mode classifier … was unavailable” | Claude could not complete its own review of the subagent. External actions may already have run. Inspect changes, run relevant tests and verify the report before relying on it. Do not automatically repeat the task. |
| Auto-review enabled but no individual review event | The runtime may have allowed the action under its current rules. This is not a per-action approval. |
| Missing models, authentication or sandbox errors | Check the provider's own login and sandbox setup, then use `/native-extern-subagent refresh`. If agy Auto is unavailable, start a new task and explicitly choose Default. |
| No prompt appears in a background or mobile session | Confirm project access in the local main chat. Remote Control needs the same running computer. An independent cloud session does not inherit the local CLIs. |

These messages describe runtime or review status. They do not by themselves indicate an account penalty. Read [Claude's permission modes](https://code.claude.com/docs/en/permission-modes) and the account risks below.

## Install in Claude Code

Run each line separately in a local Claude Code session on Windows or Linux. Disable any other installation of this plugin first.

```text
/plugin marketplace add cuffuuguu/cc-native-extern-subagent
/plugin install native-extern-subagent@cuffuuguu-plugins
/reload-plugins
/all-agents
```

Before delegating to Codex, [choose your speed](#codex-speed). For standard speed, run `/codex-speed default` in the main chat.

The model catalog depends on your account and client versions. The plugin reads the Codex model cache and calls `agy models` for the Google catalog. It groups Google reasoning variants and prefers low effort when available. Use the exact names shown by `/all-agents`.

## Gemini workspace access

Check the project path in Claude Code. On first use, choose a one-task grant or allow Auto for the project in this session. You can also run `/native-extern-subagent authorize gemini` in the main chat to choose a session grant. This is useful when a background task cannot show a permission dialog.

| agy mode | What to expect |
| --- | --- |
| Default | Your agy rules apply. Some commands and edits may run without a prompt. |
| Auto | When offered by agy, its reviewer can allow workspace edits and safe commands. It may still ask you to decide. |

For requests requiring a person, inspect the action and approve once or decline. A missing or dismissed prompt grants nothing. The plugin requests the agy terminal sandbox, passes the current directory to both the CLI and ACP session, and leaves execution to agy. It stops if the requested mode is unavailable. Use a fresh task after changing modes. Google-hosted models outside the Gemini family still start in a separate temporary folder.

**Limits.** Neither a working directory nor a terminal sandbox guarantees complete filesystem isolation. Project instructions, tools or hooks may affect execution. Claude's permission rules do not individually review agy or Codex operations. Plan mode, disabled prompting (`dontAsk`) or an unknown host mode blocks writable project sessions. Do not use an external agent to retry a denied operation. Approval and steering cannot undo changes already made.

## Try it

Ask Claude to list the available agents without sending an external task.

```text
/native-extern-subagent:delegate List the available external agents and their providers. Do not start a task.
```

Then choose a registered agent and ask for a small independent task. For example, if Luna is listed:

```text
Ask native-extern-subagent:gpt-luna to compute 19 × 27. No tools, files or further delegation. Return the agent's answer and identify any review warnings.
```

For a Gemini workspace check, use a disposable folder with a sample file you created and no confidential data. If Helium is listed, try the following.

```text
Ask native-extern-subagent:gemini-helium to read ./sample.txt and change only the word DRAFT to READY in that file. Report what changed. No network or other files.
```

Type or paste plain text in the running child's panel to send a correction to the same provider session. Only send text you intend to share with that provider. Claude may deliver queued messages at the next progress step. Delivery can be too late if the task has already finished. Verify the change in the next report. You can also ask the coordinator to send a follow-up to the same agent ID.

### Cleanup and resuming a completed child

Starting in 0.13.5, completed subagents release their provider processes. Send a follow-up to the **same agent ID in the same Claude session** to resume. The plugin checks the project, model, effort and permissions and opens a fresh connection to the same model. The native task heading includes `由 Claude 紀錄續跑`. Launching a new agent does not share this context.

The plugin reads up to 128 recent rows of that child's [Claude transcript](https://code.claude.com/docs/en/sub-agents#resume-a-subagent). It sends the original provider at most one opening user excerpt and 32 recent public text excerpts, up to about 24,000 characters in total. This uses input quota. The plugin stores routing metadata, including the working directory, without making another transcript in the worktree. Claude manages its own transcript retention.

The previous provider thread ID, internal tool state and private reasoning are not restored. Verify the current workspace before repeating work. Missing history, an unavailable model or a changed workspace or permission mode can prevent resumption. The plugin will not switch to Claude to fill in the answer. Tasks created by earlier versions may lack the required metadata. Finish active work and important follow-ups before updating.

| Command | Purpose |
| --- | --- |
| `/all-agents` | List registered types, model names, effort levels and aliases. Unconfirmed built-ins appear separately. |
| `/native-extern-subagent refresh` | Refresh the provider catalogs. |
| `/native-extern-subagent status` | Check active and resumable agents, recent public updates, ID suffixes and project authorization. |
| `/codex-steer [suffix] message` | Steer a running Codex task. |
| `/gemini-steer [suffix] message` | Send an update to a running Antigravity task. |
| `/native-extern-subagent authorize` | Review and confirm Codex project access in the current session. |
| `/native-extern-subagent authorize gemini` | Choose agy Default or Auto for Gemini in this project and session. |
| `/native-extern-subagent forget gemini` | Clear the Gemini grant only. |
| `/native-extern-subagent forget` | Clear both grants for future work. Stop active tasks separately. |
| `/native-extern-subagent release` | Explain automatic worker cleanup. Running tasks are unaffected. |

## Permissions and data

- The task, follow-ups and information gathered by the selected runtime may reach its provider. Claude receives the public response. Keep secrets and unrelated data out of delegated tasks.
- Codex uses the official [App Server](https://learn.chatgpt.com/docs/app-server) over local stdio. The plugin requires the workspace-write sandbox and [Auto-review](https://learn.chatgpt.com/docs/sandboxing/auto-review). Operations already permitted can run without an individual review. The reviewer can approve additional access, including operations outside the sandbox. Restrict work to projects you trust.
- Gemini uses [Antigravity ACP](https://antigravity.google/docs/ide/extensions/acp/) over local stdio. The plugin hands over a complete task and follow-ups. Antigravity handles reasoning, commands, editing and permissions. Project files and tool results may be sent to Google. The panel shows public text and permission requests.
- The plugin stores model catalog data and agent identity markers locally. It does not run a public inference endpoint or manage OAuth tokens. Use your own accounts and follow each provider's terms.
- The task title identifies the external model. The host's native model field can still show Claude. Check the actual changes before relying on a report, especially if a review was unavailable.

## Provider terms and account risk

**Use at your own risk.** The authors cannot guarantee access, a compliance determination or immunity from account enforcement. To the extent permitted by applicable law, the authors and contributors disclaim responsibility for account flags, verification requests, rate limits, restrictions, suspension, termination, quota use, charges, data loss and related losses. You are responsible for your accounts, authorizations and use of the services. The [MIT license](LICENSE) covers this code. Provider terms apply separately.

**OpenAI.** The [Codex App Server documentation, Auth endpoints](https://learn.chatgpt.com/docs/app-server#auth-endpoints) describes continued use by existing local or open-source integrations and recommends migrating to Sign in with ChatGPT. It explicitly states “App-server authentication has never been permitted for commercial or hosted services.” Use this integration locally with your own signed-in Codex installation. Do not provide a hosted or commercial service with this authentication path. OpenAI's [Terms of Use](https://openai.com/policies/terms-of-use/) prohibit account sharing, automated or programmatic extraction of data or output, and bypassing limits or safeguards. The [Service Terms, section 4](https://openai.com/policies/service-terms/) also address third-party licenses in generated code. These references do not establish approval of this specific plugin.

**Google Gemini via Antigravity.** Section 6 of the [Google Antigravity Terms](https://antigravity.google/terms/) expressly covers “calling it as a tool or subagent from another harness” through supported interfaces. This plugin launches unmodified `agy acp`. It does not repurpose Antigravity as a raw inference proxy, handle Google OAuth tokens directly or pool subscription access. Do not modify it to bypass the runtime, share or resell access. Sections 4–6 address supervision, data use and possible suspension. Check your plan and privacy settings before sharing any code. See also the [Google Privacy Policy](https://policies.google.com/privacy) and [OpenAI Privacy Policy](https://openai.com/policies/privacy-policy/).

Terms and product behavior can change. Check the current rules for your account, region and organization. This independent project has no provider endorsement.

## Test locally

From the repository root, run the offline checks with Node.js and the Claude Code CLI.

```powershell
node --test native-agents.test.mjs linux-transport.test.mjs
node test-native-stream.mjs
node test-native-rebuild.mjs
claude plugin test plugins/native-agents
claude plugin validate plugins/native-agents
claude plugin validate .claude-plugin/marketplace.json
```

The stream test runs the real Claude Code Agent loop with a scripted coordinator and simulated provider in a disposable directory. It checks the timing of three child messages in the SDK event stream. It does not measure desktop rendering. Pass the Claude executable path as its first argument if needed.

The rebuild test starts a new local worker and checks that it can read its own earlier public answer from Claude.

The [detailed guide](plugins/native-agents/README.md) explains opt-in live tests. They use real subscription quota. The platform-specific paths, model catalogs and supported host events may change between releases.
