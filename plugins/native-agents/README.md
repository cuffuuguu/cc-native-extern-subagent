# Native Extern Subagent 0.13.5 · Claude 原生子代理

> [!IMPORTANT]
> **每個新會話第一次派工給 Codex 前，請務必先設定速度。** 使用標準速度請輸入 `/codex-speed default`。未指定時會沿用 Codex 原本的設定，可能已開啟加速。
>
> 單獨輸入 `/codex-speed` 只會查詢。需要加速時，先確認模型支援，再用 `/codex-speed fast` 或 `/codex-speed ultrafast`。加速可能消耗更多額度。要明確選擇沿用原設定，請輸入 `/codex-speed inherit`。

### Linux 與 WSL 2 設定

支援 Linux 終端裡的 Claude Code CLI，包括 WSL 2 內直接啟動的 Linux CLI。Windows Claude Desktop 的 WSL 工作階段[目前不載入外掛](https://code.claude.com/docs/en/plugins/mods/overview#where-mods-run)。請使用 Linux 端自己的工具與登入，不需複製 Windows 登入資料。

1. 在 Linux 安裝 Git、Node.js（測試使用 v24）及 Claude Code，確認 Claude 可在 PATH 找到 `node`。外部工具會從 Linux 絕對路徑與 `~/.local/bin` 尋找，略過相對路徑和 WSL 的 Windows 磁碟路徑。
2. 用 GPT 時，安裝官方 Codex CLI 並透過 `codex login` 登入 ChatGPT。先執行一次 Codex 產生模型快取。外掛讀取絕對路徑 `CODEX_HOME` 或預設 `~/.codex` 下的 `models_cache.json`。依[官方沙箱指南](https://learn.chatgpt.com/docs/sandboxing)安裝發行版的 `bubblewrap`，確認 `codex sandbox -- /usr/bin/true` 成功。
3. 用 Gemini 時，在支援 glibc 的 Linux 安裝[官方 agy CLI](https://antigravity.google/docs/getting-started/?tab=cli)，使用 `agy login` 和 `agy models` 核對登入與型號。專案授權和 agy 沙箱要求仍適用。

Windows 與 Linux 共用下方的市集安裝指令。

已在 Ubuntu 24.04（WSL 2）驗證 Linux 引擎、工具啟動與沙箱。外部模型回覆和速度欄位以模擬通訊測試，未在 Linux 登入真實帳號推論或驗證加速計費。

### 指定子代理推理強度

先用 `/all-agents` 查每款模型可選的等級。如果清單有以下模型與等級，可直接對 Claude 說「請讓 Luna 用 medium、Helium 用 high，各自算 19 × 27，不使用工具或檔案，最後比較兩份回報。」

Claude 在每次派工的 [Agent 工具](https://code.claude.com/docs/en/sub-agents#choose-an-effort-level) 填寫 `effort`。可選範圍取模型目錄與 Agent 支援等級的交集，最多有 `low`、`medium`、`high`、`xhigh`、`max`。清單顯示「僅預設」時請省略該欄位。指定不支援的等級會停止，可先更新供應商目錄，再執行 `/native-extern-subagent refresh`。較高強度可能增加時間與用量。插話和續跑沿用原本等級，換強度請另開任務。

GPT 的等級透過 [Codex turn/start](https://learn.chatgpt.com/docs/app-server) 傳送。Gemini 選用 `agy models` 列出的完整型號，透過 [ACP](https://antigravity.google/docs/ide/extensions/acp/) 核對模型與可獨立設定的 `thought_level`。未指定時，Luna 和 agy 在有 low 時優先使用 low，其他 GPT 模型沿用 Codex 設定。外掛不套用主對話繼承的推理強度。GPT 速度可另外調整。

### 在子代理裡看進度

打開 Claude 的「背景任務」，選擇要看的子代理。Codex 完成一段公開進度，或 Gemini 在說明進度後開始使用工具時，外掛會把該段文字單獨交給 Claude，再沿用原本的外部工作階段繼續。這是分段顯示，模型只給最終答案時不會有中途文字。背景任務列和 `/native-extern-subagent status` 也能查看最近的公開文字。

為了讓 Claude 在工作結束前顯示訊息，外掛會在段落之間使用本機唯讀工具 `mcp__native-extern-subagent__progress` 確認收件。它不接受參數、不執行命令、不授權操作，也不會把回條送給其他模型。部分介面可能把回條計入工具次數或顯示「子代理進度」。若宿主不支援回條或延後顯示，部分文字可能在最後才出現。外掛不顯示例行命令、原始命令輸出或私密推理。授權請求、插話確認和導致任務停止的錯誤仍會顯示。詳細頁的「模型」欄由 Claude 控制，外部模型、來源及指定強度以任務標題為準。

### 更新與連線設定

外掛透過 Claude 自訂市集更新，不會自行下載程式。**請等所有工作及續跑結束再更新或重載。** 即使未手動重載，桌面端仍可能偵測到磁碟上的更新並切斷外部連線。看到程序中止時，請先確認工作區和原任務狀態，避免重複執行。Claude Code 的 Mods 介面可能隨版本變動。狀態指令會提示尚未測試的版本。這只是相容性提醒，無法自動修正上游介面變更。

Codex 連續 15 分鐘未收到回合事件時會停止等候。長時間沒有輸出的建置也可能觸發逾時，請先核對工作區再決定是否重跑。

需要公司網路設定時，可在啟動 Claude 前於受信任的環境中設定 `NATIVE_EXTERN_NETWORK_ENV=1`。外掛才會允許兩個 CLI 繼承 `HTTPS_PROXY`、`HTTP_PROXY`、`NO_PROXY` 和絕對路徑的 `SSL_CERT_FILE`。只接受不含帳密、路徑或查詢參數的 HTTP(S) 代理網址。請先確認你信任代理與憑證來源。實際支援依各 CLI 而定。

### Codex 速度

`/codex-speed` 查看目前設定及各速度支援的型號。用 `/codex-speed fast` 或 `/codex-speed ultrafast` 選擇速度。用 `/codex-speed default` 明確使用標準速度，或用 `/codex-speed inherit` 恢復初始行為，沿用 Codex 設定。

設定適用於本會話後續的 Codex 任務與續跑回合，不更改正在執行的回合、Claude、Gemini、推理強度或全域設定。加速可能消耗更多額度。外掛依目錄與管理政策檢查可用性，透過 [Codex App Server](https://learn.chatgpt.com/docs/app-server) 的 `serviceTierForTurn` 提出要求。若型號不支援，請改用其他速度。回覆顯示「已請求」不保證實際延遲或計費。

### 登入與常見警告

請先登入 Claude Code，再依需要設定外部服務。Claude 登入不會自動登入其他供應商。只用其中一家時，只需設定該家。外掛不要求 API 金鑰，也不需要每次派工都手動開 CLI。

| 服務 | 首次使用前 |
| --- | --- |
| GPT（Windows） | 安裝 Windows 版 Codex 桌面程式，在 Codex [用 ChatGPT 登入](https://learn.chatgpt.com/docs/auth)，並完成 Windows 沙箱設定。外掛呼叫桌面程式隨附的 Codex，單獨安裝 CLI 不足以執行此版本。 |
| Gemini | 安裝官方 [Antigravity CLI](https://antigravity.google/docs/ide/extensions/acp/)，執行 `agy login` 以 Google 帳號登入。用 `agy login --status` 和 `agy models` 核對。這裡使用的是 agy，安裝另一套 Gemini CLI 無法替代。 |

- **專案或命令授權視窗**　請檢查專案路徑、動作及分享範圍。不確定就拒絕。記住專案授權後，供應商仍可能逐項詢問。
- **Claude 顯示「The server-side auto mode classifier … was unavailable」**　表示 Claude 未能完成自己的審核。外部工具可能已經執行，請檢查實際檔案差異、測試結果及子代理回報。不要直接重跑。這類警告本身不代表帳號遭到處分。詳見 [Claude 權限模式](https://code.claude.com/docs/en/permission-modes)。
- **已啟用 Auto-review，卻沒有個別審核事件**　動作可能由現行規則直接允許，無法據此宣稱每個操作均經核准。
- **缺少型號、登入失效或沙箱無法使用**　請回官方工具確認登入和沙箱設定，再用 `/native-extern-subagent refresh` 更新。若 agy 不提供 Auto，可重新派工並明確選 Default。清單可見不保證額度足夠，各家依方案、地區和權限分別計量，Claude 協調與彙整也可能消耗額度。
- **背景或手機看不到授權視窗**　可在電腦的本機主對話先確認專案授權。手機須連回同一個本機會話，獨立雲端會話不會繼承已安裝的 CLI。

### Gemini 專案授權

**從 0.11.0 起，Gemini 在取得授權後，可以在 Claude Code 目前的專案中執行命令、讀取和修改檔案。** 首次派工前請確認路徑及任務，並閱讀下方的風控聲明。Gemini 和 Codex 的授權分開管理。

| 指令 | 用途 |
| --- | --- |
| `/native-extern-subagent authorize gemini` | 在主對話選擇本會話與目前專案的 agy Default 或 Auto 授權 |
| `/native-extern-subagent status` | 核對授權目錄、模式和執行中的子代理 |
| `/native-extern-subagent forget gemini` | 清除 Gemini 的後續專案授權，保留 Codex 的授權 |
| `/native-extern-subagent forget` | 清除兩家的後續專案授權 |
| `/gemini-steer 任務尾碼 補充內容` | 向指定工作插話，只有一個 Google 任務時可省略尾碼 |

首次派工也可只允許該次任務。若背景子代理無法顯示授權視窗，請從本機主對話使用授權指令。**Default** 遵循 agy 的權限規則，規則已允許的操作可能直接執行。**Auto** 由支援此模式的 agy 判斷是否可核准專案編輯及安全命令。兩種模式都可能要求你確認。外掛只轉交單次決定，無法確認時不授權。Auto 不可用時會停止，不會偷偷切換成其他模式。

Claude 的計畫模式、禁止詢問模式或無法確認權限時，不能啟動可寫入的 Gemini 工作。續跑必須維持原專案及 agy 模式。更換目錄或審核模式後請重新派工。清除授權不會停止正在執行的任務，也無法復原已經寫入的檔案。

### 使用條款與帳號風控免責聲明

**請自行評估並承擔使用風險。** 本專案獨立開發，未獲供應商個別認證，無法保證合規、服務不中斷或帳號不受風控。使用者須自行確認所在地、方案及組織規則，並對授權與操作負責。在適用法律允許的範圍內，作者及貢獻者不對帳號被標記、要求驗證、限流、限制功能、停權、終止服務、額度消耗、額外費用、資料遺失或相關損害承擔責任。程式碼授權不包含第三方服務的使用權。

- **OpenAI**　[Codex App Server 官方文件的 Auth endpoints](https://learn.chatgpt.com/docs/app-server#auth-endpoints) 說明既有本機或開源應用可繼續使用此驗證方式，並建議遷移至 Sign in with ChatGPT。文件明定此驗證方式不得用於商業或託管服務。本外掛使用本機官方程式及使用者自己的登入，請勿將其架設為商業代呼叫或託管服務。[OpenAI 使用條款](https://openai.com/policies/terms-of-use/) 禁止共用帳號、自動或程式化擷取資料或輸出，以及規避額度和保護機制。[服務條款第 4 節](https://openai.com/policies/service-terms/) 也提醒生成程式碼可能涉及第三方授權。
- **Google Gemini**　實際介面適用 [Google Antigravity 條款第 6 條](https://antigravity.google/terms/)。該條明列允許透過支援的介面使用未修改的官方執行環境，包含 ACP 前端及由其他代理系統呼叫其作為子代理。外掛只交辦完整任務及補充指示，由原版 agy 自行處理推論、工具和權限。不得把它改成原始模型反代、在官方執行環境外直接使用其 OAuth 憑證、繞過官方程式或共用、匯集及轉售個人額度。第 4 至 6 條亦涵蓋使用者監督責任、資料用途與服務停權風險。
- **資料與限制**　只有在可信任且允許分享的專案使用。任務、專案檔案與工具結果可能送至相應供應商，公開回報會回到 Claude。依帳號及設定，資料可能被保存、檢視或用於改進服務。請勿交辦未獲授權的資料或機密，使用前請核對 [Google 隱私權政策](https://policies.google.com/privacy) 及 [OpenAI 隱私權政策](https://openai.com/policies/privacy-policy/)。

### 安裝外掛

在 Windows 或 Linux 本機 Claude Code 會話中逐行執行。首次安裝前請閱讀下方的專案授權與資料範圍。

```text
/plugin marketplace add cuffuuguu/cc-native-extern-subagent
/plugin install native-extern-subagent@cuffuuguu-plugins
/reload-plugins
```

首次派工給 Codex 前，請在主對話設定速度。要使用標準速度，請輸入 `/codex-speed default`。每次開新會話都要重新選擇。

### 查詢子代理

輸入 `/all-agents` 或 `/native-extern-subagent agents` 查看本會話的子代理清單。指令合併外掛註冊表、Claude 本機的自訂代理清單與引擎提供的代理類型，不會呼叫模型。依來源分組，外部代理另列模型與簡稱。若引擎尚未提供內建清單，已核對過的引擎版本會另列內建參考值。這不保證個別模型帳號、額度或授權均可用。

外掛名稱與派工前綴已改為 `native-extern-subagent`。請等工作完成後再更新或重載外掛。原本的插話指令 `/codex-steer` 和 `/gemini-steer` 保留。GPT 子代理可使用本機進度回條，回報階段使用 Claude 提供的 SubagentHandback。

### 外部子代理從哪裡來

- **OpenAI · Codex** 讀取本機 Codex 模型快取的可見型號。執行時再次核對目錄、ChatGPT 登入及實際型號。新型號的代理名稱以 `codex-` 開頭。
- **Google · agy** 透過官方 `agy models` 讀取 Google 帳號目錄，結果在本機快取一小時。同一款模型只註冊一次，有低強度時優先選低強度，排除內部協調器。Google 供應的 Claude 或 GPT 類型以 `agy-` 開頭，使用 Google 訂閱、ACP 和獨立暫存目錄。
- 用 `/native-extern-subagent refresh` 重讀本機 Codex 快取和 agy 目錄。若查詢失敗，保留本會話該來源先前的清單並顯示提示。新增的代理可在下一輪派工。列出型號不保證有可用額度。

### 背景啟動、續跑與插話

每次啟動或續跑會讀取 Claude 引擎的權限模式，並核對這次派工附帶的模式。任一來源明確限制操作時都會停止。若兩者都讀不到，不開啟可寫入工作階段。Auto 模式下，啟動失敗的原因也會透過原生 SubagentHandback 送回主代理。

用 `/native-extern-subagent status` 查看最近四次 GPT 或 Gemini 任務的尾碼、起始事件與模式。若顯示「派工 缺值 · 引擎 auto」，表示外掛可從引擎確認模式，仍須通過專案授權。這些診斷只存在本會話記憶體，不含任務內容。

主代理以 SendMessage 指定執行中的子代理 ID 時，Claude 接受傳送後外掛就轉交插話。Codex 使用 [turn/steer](https://learn.chatgpt.com/docs/app-server)，Google 使用同一個 agy ACP session。請以面板的確認和後續工作結果核對。已開始的命令不會自動撤銷。

### 工作完成後的記憶體與續跑

從 0.13.5 開始，每個子代理完成後就關閉自己的外部程序。執行中的插話仍走現有連線。任務完成後，請在相同 Claude 會話用 `SendMessage` 傳訊給原代理 ID。續跑時會顯示「由 Claude 紀錄續跑」，外掛重新核對工作目錄、型號、推理強度和專案授權，再用相同模型建立新連線。另派同型號的代理會開始獨立任務。

外掛只從[該代理的 Claude 紀錄](https://code.claude.com/docs/en/sub-agents#resume-a-subagent)讀取最近 128 筆，取其中一段開頭任務和最多 32 段近期公開文字，合計上限約 24,000 字元。這些內容會再次送給原供應商，會消耗輸入額度。外掛只另存代理與模型、目錄等識別資料，不在工作樹裡寫入完整對話。Claude 的紀錄仍依自己的保留政策管理。

外部 thread 或 session ID、工具的內部狀態及私密推理都不會復原。內容可能不完整，請先核對工作區再繼續操作。原生紀錄缺失、身分或模型無法確認、工作目錄或授權模式不符時會停止，不改由 Claude 回答。舊版建立的任務可能缺少重建所需資料，請等手上的工作和重要續跑結束後再更新。

`/native-extern-subagent status` 顯示本會話已完成的子代理數量。`/native-extern-subagent release` 保留相容性並說明自動釋放機制，不會停止執行中的工作。

### Codex 專案授權

Claude 保留原生 Agent 派工和回報流程。GPT 子代理經官方 [Codex App Server](https://learn.chatgpt.com/docs/app-server) 的本機 stdio 執行獨立任務。登入由官方程式管理，外掛不讀取登入權杖、不設網路接入點，也不提供通用模型 API。請勿共用帳號或用它重跑遭拒的操作。

1. 僅在可信任的專案交辦。第一次啟動 GPT 時，核對工作目錄與任務後，選擇「拒絕」、「允許這一次」或「本會話允許這個專案」。若授權視窗不可用，任務會停止。計畫模式及禁止詢問的模式不開啟可寫入工作階段。
2. Codex 在該目錄使用自己的命令、讀寫和修補工具。它可能讀取專案指示與檔案，並將內容及命令結果送往 OpenAI。Claude 的工具規則不會逐項套用到 Codex。工作區寫入沙箱不保證只能讀專案內的檔案。不要交辦含有不宜分享資料的工作區。
3. 使用 `workspace-write`、`on-request` 與 `auto_review`。預設限制工具連網。沙箱和規則已允許的操作通常直接執行，超出範圍的請求可由 [OpenAI Auto-review](https://learn.chatgpt.com/docs/sandboxing/auto-review) 核准，包括沙箱外操作。核准不代表操作一定安全。外掛不自動回答人工核准請求。若設定不符、操作遭拒或審核逾時，任務停止，已執行的變更不會自動復原。
4. 若背景子代理無法顯示授權視窗，可從本機主對話輸入 `/native-extern-subagent authorize`，手動確認本會話的專案授權。此指令不啟動模型。`/native-extern-subagent forget` 清除後續任務的會話授權。要中止當前工作，請在 Claude 原生面板停止該子代理。

外掛仍會核對審核事件，無法確認必要的核准時會停止。沙箱內的操作可能不經個別審核。Claude 自身仍可能顯示派工、回報或安全分類器警告。

### 讓 Claude 辨認與呼叫子代理

內建 [delegate Skill](skills/delegate/SKILL.md) 會引導 Claude 依當前 Agent 工具提供的類型、模型描述與簡稱派工。可以直接用自然語言，也可明確呼叫 `/native-extern-subagent:delegate`。

```text
/native-extern-subagent:delegate 列出本會話可用的外部子代理、簡稱和用途，先不要啟動。
```

Skill 沒有固定型號或預設替代模型。新型號須先由外掛支援並在會話中註冊。若只更新型號或簡稱，毋須同步修改 Skill。狀態指令用於查詢註冊結果，Skill 用於協助模型理解需求與選擇代理。

### 在桌面和手機上確認子代理

在 Windows 的 Claude Desktop → Code 或 Linux 的 Claude Code 終端開啟本機會話，輸入 `/native-extern-subagent status` 查看註冊類型、型號和簡稱。即使目前沒有執行中的代理，仍可啟動新任務。更新前的會話可先執行 `/reload-plugins`。

手機透過 [Remote Control](https://code.claude.com/docs/en/remote-control) 開啟同一個會話。可先在電腦的該會話輸入 `/rc` 並依提示連線，讓電腦保持喚醒。另開的雲端會話不會自動繼承本機外掛、Codex 和 agy。[Claude Code 的執行環境說明](https://code.claude.com/docs/en/plugins/mods/overview#where-mods-run)

簡稱寫在 [Claude 選擇子代理時讀取的描述](https://code.claude.com/docs/en/sub-agents) 中。自然語言可以說「派 luna6 和 helium」，直接指定 Agent 的 `subagent_type` 時使用 `native-extern-subagent:gpt-luna` 和 `native-extern-subagent:gemini-helium`。

Claude Desktop 的本機 Code 對話使用原生 Claude 模型選單。會話開始時讀取目錄，只有派工才會建立外部模型任務。以下是保留簡稱的部分例子，實際可用類型以當前清單為準。

| 指定子代理 | 執行方式 |
| --- | --- |
| `general-purpose`，`model=haiku` | Claude 原生 Haiku |
| `native-extern-subagent:gpt-luna` | GPT-6 Luna，低強度 |
| `native-extern-subagent:gpt` | GPT-6.3 Astra |
| `native-extern-subagent:gemini-helium` | Gemini Helium，低強度 |
| `native-extern-subagent:gemini` | Gemini Neon，低強度 |
| `native-extern-subagent:gemini-carbon`、`native-extern-subagent:gemini-hydrogen` | 對應的 Gemini 低強度型號 |

在 Claude 輸入 `/native-extern-subagent status` 可查看版本及運作中的外部子代理。工作進度和回報使用 Claude 的原生面板。外部服務故障時會回報停止。原生介面顯示的 Claude 模型標籤無法驗證外部執行型號。請檢查回報與審核警告。Claude 的原生權限和審核規則仍然適用。

### 可直接貼上的小型測試

```text
請使用原生 Agent 各啟動一次下列三個子代理，只把各自那一行任務交給對應代理。
general-purpose（model=haiku）計算 17×23，只回 H=數字。
native-extern-subagent:gpt-luna 計算 19×27，只回 L=數字。
native-extern-subagent:gemini-helium 計算 23×31，只回 G=數字。
所有代理都不得用工具、讀寫檔案、執行命令或再派工。不要重試或代答。收到回報後列原文，缺少的標記缺失。
```

預期收到 H=391、L=513、G=713。

### 插話與資料範圍

可在執行中的子代理面板直接輸入或貼上純文字。Claude 會先排入該代理的佇列，可能到下一次進度回報才交付。外掛收到使用者訊息後會轉交同一個 Codex 或 agy 工作階段。只輸入要分享給該供應商的內容。若任務已接近結束，訊息可能來不及生效。請核對後續行為，不能只看 Claude 顯示的排隊狀態。

執行中的外部子代理也可接收 Claude 協調者指定給該代理的訊息。送出時間、原生面板有無輸入欄及實際處理時機依執行環境而定。也可用 `/codex-steer 補充內容` 或 `/gemini-steer 補充內容`。同時有多個工作時，從 `/native-extern-subagent status` 取得任務尾碼，例如 `/codex-steer abc123 暫停修改，只整理結果`。請看面板是否收到 Codex 的插話確認。插話不會復原已完成的工作。

外掛只交給外部工具該子代理的任務和指向它的補充，結果回到 Claude。Claude 撰寫的交辦文字本身也可能包含專案內容，請勿交辦機密資料。

- GPT 由已登入 ChatGPT 的 Windows Codex 桌面版隨附程式或 Linux Codex CLI 處理。每個新代理獨立建立工作階段，續跑時用該代理的 Claude 紀錄建立新連線。原始命令輸出不由外掛直接轉發，模型的公開回覆仍可能引用內容。
- Gemini 使用原版 [Antigravity ACP](https://antigravity.google/docs/ide/extensions/acp/) 和 Google 登入。外掛將目前目錄傳給官方 CLI 及 ACP 會話，請求終端沙箱。目錄與沙箱不保證所有檔案都完全隔離，專案設定及 hooks 也可能影響執行。Claude 不逐項審查 agy 的工具。面板顯示公開文字和授權請求，沒有完整的指令輸出或原生差異卡。其他 Google 代管的非 Gemini 模型仍使用空白暫存目錄。

### 本機安裝與驗證

Windows 使用者請安裝 Node.js，確認 Claude 的 PATH 能找到 `node.exe`。使用哪家服務就先在該服務的官方工具登入。Codex 需要 Windows 版桌面程式及已啟用的沙箱，Google 需要 `%LOCALAPPDATA%/agy/bin/agy.exe`。更新後另開本機 Code 對話，必要時重新啟動 Claude。不要同時啟用不同市集的同名外掛。

在包含 .claude-plugin/marketplace.json 的根目錄執行 `node --test native-agents.test.mjs linux-transport.test.mjs`。明確設置環境變數 `NATIVE_AGENT_LIVE=1` 才會另跑兩次真實模型請求，使用各家訂閱額度。此測試模擬 Claude 的事件，不包含桌面端權限或視覺驗證。

可在空白暫存工作區用 `node test-codex-review.mjs --live` 驗證讀寫與插話。加上 `--review` 改為測試單一輸出文字命令的額外權限審核。兩種測試各使用一次真實 Codex 回合。

執行 `node test-native-rebuild.mjs` 可驗證子代理程序退出後是否能從 Claude 紀錄重建上下文。執行 `node test-native-stream.mjs` 會用實際 Claude Code 的 Agent 迴圈、模擬供應商及獨立暫存目錄，核對 SDK 的三段子代理訊息是否分時抵達。這項測試不會量測桌面版畫面更新。

設定 `NATIVE_PANEL_LIVE=1` 可用兩家 CLI 各測一次中途回報與指定水果的插話，消耗訂閱額度。測試程式模擬 Claude 的面板投遞事件。另可設定 `LUNA_BACKGROUND_LIVE=1` 或 `GEMINI_BACKGROUND_LIVE=1` 後執行 `node --test native-agents.test.mjs`，測試真實插話與續跑。`AGY_WORKSPACE_LIVE=1` 測試 Helium 在暫存專案執行命令、修改既有檔案、插話及續跑，`AGY_PERMISSION_LIVE=1` 則測試 Default 模式。Claude 端的派工、模式與授權由測試程式模擬。`claude plugin test plugins/native-agents` 可在 Claude 外掛測試引擎驗證派工與回報流程。
