import {isAbsolute,resolve} from 'node:path'

export function threadOptions(cwd,model){
  return {
    cwd,model,modelProvider:'openai',allowProviderModelFallback:false,ephemeral:true,
    approvalPolicy:'on-request',approvalsReviewer:'auto_review',
    sandbox:'workspace-write',runtimeWorkspaceRoots:[cwd],
    config:{sandbox_workspace_write:{network_access:false,writable_roots:[]}},
    developerInstructions:'You are an independent Codex subagent. Complete only the delegated task in the selected project. Use your own sandboxed tools. Do not delegate, use other agent CLIs or relay requests to other models. Respect user and project restrictions. Do not repeat denied actions, change approval settings or use another route after a refusal. Keep secrets and private tool output out of your report. For long tasks, share brief public commentary at meaningful milestones in the user’s language unless the task requests silence or only a final answer. Report actual results, changed files, limitations and any failed checks.'
  }
}
function samePath(a,b){
  if(typeof a!=='string'||!isAbsolute(a))return false
  const norm=p=>process.platform==='win32'?resolve(p).toLowerCase():resolve(p)
  return norm(a)===norm(b)
}
export function assertPolicy(s,cwd,model){
  if(!s||s.model!==model||s.modelProvider!=='openai'||!samePath(s.cwd,cwd))
    throw Error('Codex 工作目錄、模型或供應商不符。')
  if(s.approvalPolicy!=='on-request'||s.approvalsReviewer!=='auto_review')
    throw Error('Codex 未確認 OpenAI Auto-review，已停止。')
  const sandbox=s.sandboxPolicy??s.sandbox
  if(sandbox?.type!=='workspaceWrite'||sandbox.networkAccess!==false||
    !Array.isArray(sandbox.writableRoots)||sandbox.writableRoots.some(p=>!samePath(p,cwd))||
    (s.runtimeWorkspaceRoots!=null&&(!Array.isArray(s.runtimeWorkspaceRoots)||s.runtimeWorkspaceRoots.some(p=>!samePath(p,cwd)))))
    throw Error('Codex 的工作區沙箱、寫入根目錄或網路限制不符。')
}
export function checkInventory(inventory){
  if(!Array.isArray(inventory?.data)||inventory.nextCursor||inventory.data.some(s=>
    s.runtimeStatus!=='disabled'||Object.keys(s.tools||{}).length||s.resources?.length||s.resourceTemplates?.length))
    throw Error('無法確認 MCP 已隔離。')
}
export function disableServers(servers){
  if(!Array.isArray(servers))throw Error('無法確認 Codex MCP 清單。')
  const args=[]
  for(const entry of servers){
    if(entry.enabled===false)continue
    if(!/^[\w-]+$/.test(entry.name))throw Error('無法隔離 Codex MCP 連接器。')
    args.push('-c','mcp_servers.'+entry.name+'.enabled=false')
  }
  return args
}
const actions={command:'命令',execve:'程式',writeStdin:'輸入',applyPatch:'檔案修改',networkAccess:'網路',requestPermissions:'額外權限'}
const phases={inProgress:'執行中',completed:'完成',failed:'失敗',declined:'遭拒'}
// Only structured events from this turn affect review status. The server
// controls execution. This client never sends an approval or replays a call.
export function progressTracker(thread,turn,notify){
  const pending=new Set(),finished=new Set()
  let tools=0,approved=0
  return (method,p)=>{
    if(p.threadId!==thread||p.turnId!==turn)return
    if(method==='item/autoApprovalReview/started'||method==='item/autoApprovalReview/completed'){
      const id=p.reviewId
      if(typeof id!=='string'||!id)throw Error('OpenAI Auto-review 未提供審核識別碼。')
      if(finished.has(id)){
        if(method.endsWith('/completed')&&p.review?.status==='approved'&&p.decisionSource==='agent')return
        throw Error('OpenAI Auto-review 收到衝突的審核事件。')
      }
      const name=actions[p.action?.type]||'操作'
      if(method.endsWith('/started')){
        pending.add(id)
        notify('OpenAI Auto-review · 審核中 · '+name)
        return
      }
      pending.delete(id)
      finished.add(id)
      if(p.review?.status!=='approved'||p.decisionSource!=='agent'){
        const reason={denied:'拒絕',timedOut:'逾時',aborted:'中止'}[p.review?.status]||'無法確認核准'
        throw Error('OpenAI Auto-review · '+reason+' · '+name+'。請檢查已完成的操作。')
      }
      approved++
      notify('OpenAI Auto-review · 已核准 · '+name)
    }
    if(method==='item/started'||method==='item/completed'){
      const item=p.item
      if(['mcpToolCall','collabAgentToolCall','dynamicToolCall'].includes(item?.type))
        throw Error('不接受外部工具或再次派工。')
      if(!['commandExecution','fileChange'].includes(item?.type))return
      const start=method==='item/started'
      if(start)tools++
      const label=item.type==='commandExecution'?'命令':'檔案修改'
      const code=!start&&Number.isInteger(item.exitCode)?' · exit '+item.exitCode:''
      notify('Codex '+label+' · '+(start?'已提出':phases[item.status]||'結束')+code,start)
      if(!start&&item.status==='declined')throw Error('Codex 操作遭拒，已停止。')
    }
    if(method==='turn/completed'){
      if(pending.size)throw Error('OpenAI Auto-review 尚未回傳完整結果。')
      if(tools||approved)notify('Codex 工具 '+tools+' 次 · '+(approved?'Auto-review 已核准 '+approved+' 次':'未收到個別審核事件'))
    }
  }
}
