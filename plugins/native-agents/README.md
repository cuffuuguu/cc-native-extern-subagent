# Native Extern Subagent 0.10.1 · Claude 原生子代理

在 Windows 的 Claude Code 本機工作階段輸入以下指令安裝。首次安裝前請閱讀下方的專案授權與資料範圍。

```text
/plugin marketplace add cuffuuguu/native-extern-subagent
/plugin install native-extern-subagent@cuffuuguu-plugins
/reload-plugins
```

### 查詢子代理

輸入 `/all-agents` 或 `/native-extern-subagent agents` 查看本會話的子代理清單。指令合併外掛註冊表、Claude 本機的自訂代理清單與引擎提供的代理類型，不會呼叫模型。依來源分組，外部代理另列模型與簡稱。若引擎尚未提供內建清單，已核對過的引擎版本會另列內建參考值。這不保證個別模型帳號、額度或授權均可用。

外掛名稱與派工前綴已改為 `native-extern-subagent`。更新後在舊會話執行 `/reload-plugins`，請重新啟動一個 `native-extern-subagent:gpt-luna` 任務。原本的插話指令 `/codex-steer` 和 `/gemini-steer` 保留。GPT 的工具清單留空，只有回報階段使用 Claude 提供的 SubagentHandback。

### 外部子代理從哪裡來

- **OpenAI · Codex** 讀取本機 Codex 模型快取的可見型號。執行時再次核對目錄、ChatGPT 登入及實際型號。新型號的代理名稱以 `codex-` 開頭。
- **Google · agy** 透過官方 `agy models` 讀取 Google 帳號目錄，結果在本機快取一小時。同一款模型只註冊一次，有低強度時優先選低強度，排除內部協調器。Google 供應的 Claude 或 GPT 類型以 `agy-` 開頭，使用 Google 訂閱、ACP 和獨立暫存目錄。
- 用 `/native-extern-subagent refresh` 重讀本機 Codex 快取和 agy 目錄。若查詢失敗，保留本會話該來源先前的清單並顯示提示。新增的代理可在下一輪派工。列出型號不保證有可用額度。

### 背景啟動、續跑與插話

每次啟動或續跑會讀取 Claude 引擎的權限模式，並核對這次派工附帶的模式。任一來源明確限制操作時都會停止。若兩者都讀不到，不開啟可寫入工作階段。Auto 模式下，啟動失敗的原因也會透過原生 SubagentHandback 送回主代理。

用 `/native-extern-subagent status` 查看最近四次 GPT 任務的尾碼、起始事件與模式。若顯示「派工 缺值 · 引擎 auto」，表示外掛可從引擎確認模式，仍須通過專案授權。這些診斷只存在本會話記憶體，不含任務內容。

主代理以 SendMessage 指定執行中的子代理 ID 時，Claude 接受傳送後外掛就轉交插話。Codex 使用 [turn/steer](https://learn.chatgpt.com/docs/app-server)，Google 使用同一個 agy ACP session。請以面板的確認和後續工作結果核對。已開始的命令不會自動撤銷。

同一個 Claude 本機會話內，正常完成的子代理保留原本的 Codex thread 或 agy session。用同一個代理 ID 續跑即可延續對話，另派同型號會建立獨立對話。續跑仍會檢查工作目錄與專案授權。新任務的標題和回覆開頭顯示外部型號及來源，原生模型欄可能仍標示 Claude。

`/native-extern-subagent status` 列出可續跑任務。`/native-extern-subagent release` 關閉全部閒置連線，不影響執行中的代理。閒置程序會占用記憶體。重新載入外掛、會話結束或外部程序中止會失去連線。外掛在本機記錄代理 ID 對應的模型和標題，不保存提示詞或登入憑證。辨認到失去連線的任務時會停止，不能復原舊版已關閉的工作階段。

### Codex 專案授權

Claude 保留原生 Agent 派工和回報流程。GPT 子代理經官方 [Codex App Server](https://learn.chatgpt.com/docs/app-server) 的本機 stdio 執行獨立任務。登入由官方程式管理，外掛不讀取登入權杖、不設網路接入點，也不提供通用模型 API。請勿共用帳號或用它重跑遭拒的操作。

1. 僅在可信任的專案交辦。第一次啟動 GPT 時，核對工作目錄與任務後，選擇「拒絕」、「允許這一次」或「本會話允許這個專案」。若授權視窗不可用，任務會停止。計畫模式及禁止詢問的模式不開啟可寫入工作階段。
2. Codex 在該目錄使用自己的命令、讀寫和修補工具。它可能讀取專案指示與檔案，並將內容及命令結果送往 OpenAI。Claude 的工具規則不會逐項套用到 Codex。工作區寫入沙箱不保證只能讀專案內的檔案。不要交辦含有不宜分享資料的工作區。
3. 使用 `workspace-write`、`on-request` 與 `auto_review`。預設限制工具連網。沙箱和規則已允許的操作通常直接執行，超出範圍的請求可由 [OpenAI Auto-review](https://learn.chatgpt.com/docs/sandboxing/auto-review) 核准，包括沙箱外操作。核准不代表操作一定安全。外掛不自動回答人工核准請求。若設定不符、操作遭拒或審核逾時，任務停止，已執行的變更不會自動復原。
4. 若背景子代理無法顯示授權視窗，可從本機主對話輸入 `/native-extern-subagent authorize`，手動確認本會話的專案授權。此指令不啟動模型。`/native-extern-subagent forget` 清除後續任務的會話授權。要中止當前工作，請在 Claude 原生面板停止該子代理。

面板以文字顯示工具類別、執行狀態和收到的審核事件，不重建 Bash 工具卡或檔案差異卡。「已啟用」只表示工作階段的設定通過檢查。「已核准」才表示收到一次正式核准。Claude 自身仍可能顯示派工、回報或安全分類器警告。

### 讓 Claude 辨認與呼叫子代理

內建 [delegate Skill](skills/delegate/SKILL.md) 會引導 Claude 依當前 Agent 工具提供的類型、模型描述與簡稱派工。可以直接用自然語言，也可明確呼叫 `/native-extern-subagent:delegate`。

```text
/native-extern-subagent:delegate 列出本會話可用的外部子代理、簡稱和用途，先不要啟動。
```

Skill 沒有固定型號或預設替代模型。新型號須先由外掛支援並在會話中註冊。若只更新型號或簡稱，毋須同步修改 Skill。狀態指令用於查詢註冊結果，Skill 用於協助模型理解需求與選擇代理。

### 在桌面和手機上確認子代理

在 Windows 的 Claude Desktop → Code 開本機會話，輸入 `/native-extern-subagent status` 查看註冊類型、型號和簡稱。即使目前沒有執行中的代理，仍可啟動新任務。更新前的會話可先執行 `/reload-plugins`。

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

執行中的外部子代理可接收 Claude 協調者指定給該代理的訊息。送出時間、原生面板有無輸入欄及實際處理時機依執行環境而定。也可用 `/codex-steer 補充內容` 或 `/gemini-steer 補充內容`。同時有多個工作時，從 `/native-extern-subagent status` 取得任務尾碼，例如 `/codex-steer abc123 暫停修改，只整理結果`。請看面板是否收到 Codex 的插話確認。插話不會復原已完成的工作。

外掛只交給外部工具該子代理的任務和指向它的補充，結果回到 Claude。Claude 撰寫的交辦文字本身也可能包含專案內容，請勿交辦機密資料。

- GPT 由已登入 ChatGPT 的 Codex 桌面版隨附程式處理。每個新代理獨立建立工作階段，續跑沿用同一條連線。工具摘要以外的原始命令輸出不由外掛直接轉發，模型的公開回覆仍可能引用內容。
- Gemini 使用原版 [Antigravity ACP](https://antigravity.google/docs/ide/extensions/acp/) 和 Google 登入。每個任務從獨立的空白暫存資料夾啟動。暫存資料夾不提供作業系統隔離，工具和權限由 agy 管理。外掛不接受長期授權。依 [Google 條款第 6 條](https://antigravity.google/terms/) 使用官方介面，不直接存取 OAuth 權杖，也不建立模型推論服務。

### 本機安裝與驗證

在 Windows 安裝 Node.js，確認 Claude 的 PATH 能找到 `node.exe`。使用哪家服務就先在該服務的官方工具登入。Codex 需要 Windows 版桌面程式及已啟用的沙箱，Google 需要 `%LOCALAPPDATA%/agy/bin/agy.exe`。更新後另開本機 Code 對話，必要時重新啟動 Claude。不要同時啟用不同市集的同名外掛。

在包含 .claude-plugin/marketplace.json 的根目錄執行 `node --test native-agents.test.mjs`。明確設置環境變數 `NATIVE_AGENT_LIVE=1` 才會另跑兩次真實模型請求，使用各家訂閱額度。此測試模擬 Claude 的事件，不包含桌面端權限或視覺驗證。

可在空白暫存工作區用 `node test-codex-review.mjs --live` 驗證讀寫與插話。加上 `--review` 改為測試單一輸出文字命令的額外權限審核。兩種測試各使用一次真實 Codex 回合。

另可設定 `LUNA_BACKGROUND_LIVE=1` 後執行 `node --test native-agents.test.mjs`，在獨立暫存目錄以真實 Luna 驗證寫檔後插話與續跑。設定 `GEMINI_BACKGROUND_LIVE=1` 可測 Helium 的插話與續跑。Claude 端的派工、模式與授權由測試程式模擬。`claude plugin test plugins/native-agents` 可在 Claude 外掛測試引擎驗證缺少派工資料的回報流程。
