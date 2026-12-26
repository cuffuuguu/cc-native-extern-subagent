import {spawn,execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {existsSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {threadOptions,assertPolicy,disableServers,checkInventory,progressTracker} from './codex-policy.mjs'

import {readCodex} from './inventory.mjs'
const model=process.argv[2]
if(process.argv[3]!=='child'||!readCodex().some(m=>m.id===model))throw Error('Expected a visible Codex subagent')
const cwd=process.cwd()
const scratch=mkdtempSync(join(tmpdir(),'native-extern-subagent-'))
const allowed=/^(PATH|PATHEXT|SYSTEMROOT|COMSPEC|WINDIR|TEMP|TMP|USERPROFILE|HOME|HOMEDRIVE|HOMEPATH|USERNAME|USERDOMAIN|LOCALAPPDATA|APPDATA|PROGRAMDATA|PROGRAMFILES(\(X86\))?|SYSTEMDRIVE|LANG|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE)$/i
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>allowed.test(k)))
const emit=data=>process.stdout.write(JSON.stringify(data)+'\n')
let child,thread,turn,requestId=0,progress,active=false,shuttingDown=false,timer
const pending=new Map(),streamed=new Set()
function shutdown(){
  if(shuttingDown)return
  shuttingDown=true
  clearTimeout(timer)
  if(child){
    if(thread&&turn&&active&&child.stdin.writable)send({id:++requestId,method:'turn/interrupt',params:{threadId:thread,turnId:turn}})
    child.stdin.end()
    setTimeout(()=>{if(child.exitCode===null)child.kill()},900).unref()
  }
  try{rmSync(scratch,{recursive:true,force:true,maxRetries:3})}catch{}
  process.exitCode=0
  setTimeout(()=>process.exit(),1300).unref()
  process.stdin.pause()
}
function fail(message){
  if(shuttingDown)return
  emit({kind:'error',message})
  shutdown()
}
function resetTimer(ms=300000){
  clearTimeout(timer)
  timer=setTimeout(()=>fail('Codex 等候回應逾時。請檢查登入和額度。'),ms)
}
function send(msg){child.stdin.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n')}
function call(method,params){
  return new Promise((resolve,reject)=>{
    const id=++requestId
    pending.set(id,{method,resolve,reject})
    send({id,method,params})
  })
}
function handle(msg){
  if(shuttingDown)return
  const {id,method,params:p={}}=msg
  if(!method){
    const entry=pending.get(id)
    if(!entry)return
    pending.delete(id)
    if(msg.error){
      const info=String(msg.error.message||'')
      const hint=/quota|rate.limit|credits|usage limit/i.test(info)?'請檢查訂閱額度。':/authentication|login|unauthorized/i.test(info)?'請在 Codex 重新登入 ChatGPT。':'請檢查 Codex 版本及帳號可用模型。'
      entry.reject(Error(entry.method+' ('+msg.error.code+') '+hint))
    }else entry.resolve(msg.result)
    return
  }
  if(id!=null){
    send({id,error:{code:-32601,message:'No client-side approvals or dynamic tools.'}})
    return fail('Codex 要求額外互動或人工核准，未放行。')
  }
  if(!thread||p.threadId!==thread)return
  if(method==='thread/settings/updated')assertPolicy(p.threadSettings,cwd,model)
  if(!active)return
  // guardianWarning can also accompany an approval. It contains free-form
  // rationale, not a verdict. Only the matching structured event counts.
  if(method==='guardianWarning')return
  if(method==='turn/started'){
    if(turn&&turn!==p.turn.id)throw Error('Codex 回合識別不符。')
    if(progress)return
    turn=p.turn.id
    progress=progressTracker(thread,turn,text=>emit({kind:'activity',text}))
    emit({kind:'ready'})
  }
  if(!turn||p.turnId&&p.turnId!==turn)return
  resetTimer()
  if(method==='turn/completed'&&p.turn.id!==turn)return
  if(!progress&&method==='turn/completed')return fail('缺少 Codex 回合開始事件，無法核對審核狀態。')
  progress?.(method,method==='turn/completed'?{...p,turnId:p.turn.id}:p)
  if(method==='item/agentMessage/delta' && p.delta){
    streamed.add(p.itemId)
    emit({kind:'text',text:p.delta})
  }else if(method==='item/completed' && p.item?.type==='agentMessage'){
    if(!streamed.has(p.item.id)&&p.item.text)emit({kind:'text',text:p.item.text})
    if(p.item.phase==='commentary')emit({kind:'text',text:'\n\n'})
  }else if(method==='turn/completed' && (!turn||turn===p.turn.id)){
    active=false
    clearTimeout(timer)
    if(p.turn.status!=='completed')return fail('Codex 回合未完成，請檢查帳號用量或連線。')
    emit({kind:'done'})
  }
}
async function start(){
  const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const opts={cwd:scratch,env,encoding:'utf8',timeout:18000,windowsHide:true,stdio:['ignore','pipe','pipe']}
  const root=execFileSync(shell,['-NoProfile','-NonInteractive','-Command','(Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation'],opts).trim()
  const file=join(root,'app','resources','codex.exe')
  if(!root || !existsSync(file))throw Error('找不到 Codex 桌面版。')
  const flags=['sleep_tool','apps','computer_use','hooks','plugins','multi_agent','multi_agent_v2','memories','image_generation','view_image'].flatMap(k=>['--disable',k])
  const mcp=['-c','mcp_servers={}']
  const list=JSON.parse(execFileSync(file,[...flags,...mcp,'mcp','list','--json'],{...opts,cwd}))
  mcp.push(...disableServers(list))
  child=spawn(file,['app-server','--stdio','--forced-login-method','chatgpt',...flags,
    ...mcp,'-c','web_search="disabled"','-c','model_provider="openai"'],
    {cwd:scratch,env,windowsHide:true,stdio:['pipe','pipe','ignore']})
  child.on('error',()=>fail('無法啟動 Codex。'))
  child.stdin.on('error',()=>fail('Codex 輸入連線已中止。'))
  child.on('exit',()=>fail('Codex App Server 已結束。請檢查版本。'))
  createInterface({input:child.stdout}).on('line',line=>{
    try{handle(JSON.parse(line))}catch(e){fail(e instanceof SyntaxError?'無法解析 Codex 回應。':e.message)}
  })
  await call('initialize',{clientInfo:{name:'native_extern_subagent',title:'Native Extern Subagent for Claude Code',version:'0.11.0'},capabilities:{experimentalApi:true}})
  send({method:'initialized'})
  const {account}=await call('account/read',{refreshToken:false})
  if(account?.type!=='chatgpt')throw Error('請先透過 Codex 桌面版登入 ChatGPT。本外掛不使用 API 金鑰。')
  const sandbox=await call('windowsSandbox/readiness',{})
  if(sandbox.status!=='ready')throw Error('Windows Codex 沙箱未就緒，請在 Codex 完成設定。')
  const params=threadOptions(cwd,model)
  params.useSearchMcp=false
  params.config.mcp_servers=Object.fromEntries(list.map(s=>[s.name,{enabled:false}]))
  const session=await call('thread/start',params)
  assertPolicy(session,cwd,model)
  thread=session.thread?.id
  if(!thread)throw Error('Codex 未建立子代理對話。')
  const inventory=await call('mcpServerStatus/list',{threadId:thread})
  checkInventory(inventory)
}
async function receive(m){
  if(shuttingDown)return
  if(m.kind==='cancel')return shutdown()
  if(m.kind==='steer'&&active&&turn&&typeof m.text==='string'&&m.text.trim()){
    const expected=turn
    try{
      const ack=await call('turn/steer',{threadId:thread,expectedTurnId:expected,input:[{type:'text',text:m.text}]})
      if(active&&turn===expected)emit({kind:'activity',text:ack.turnId===expected?'Codex 已收到插話':'Codex 未確認插話'})
    }catch{if(active&&turn===expected)emit({kind:'activity',text:'Codex 未接受插話'})}
    return
  }
  if(m.kind==='steer')return
  const resume=m.kind==='resume'
  if(active||(resume?!thread:m.kind!=='prompt'||thread)||typeof m.text!=='string'||!m.text.trim())
    throw Error('沒有相符的 Codex 工作階段，未建立替代對話。')
  active=true
  turn=undefined
  progress=undefined
  streamed.clear()
  resetTimer()
  if(!resume)await start()
  else{
    const {account}=await call('account/read',{refreshToken:false})
    if(account?.type!=='chatgpt'||(await call('windowsSandbox/readiness',{})).status!=='ready')
      throw Error('Codex 登入或沙箱未就緒。')
    checkInventory(await call('mcpServerStatus/list',{threadId:thread}))
  }
  if(shuttingDown)return
  emit({kind:'activity',text:model+' · '+(resume?'沿用原 Codex 對話':'Codex 工作區沙箱')+' · OpenAI Auto-review 已啟用'})
  const started=await call('turn/start',{threadId:thread,approvalPolicy:'on-request',approvalsReviewer:'auto_review',
    ...(model==='gpt-6-luna'?{effort:'low'}:{}),input:[{type:'text',text:m.text}]})
  if(turn&&turn!==started.turn.id)throw Error('Codex 啟動的回合不符。')
  turn=started.turn.id
}
const input=createInterface({input:process.stdin})
input.on('line',line=>{
  try{receive(JSON.parse(line)).catch(e=>fail(e.code||e instanceof SyntaxError?'Codex 啟動失敗，請檢查工具版本與登入狀態。':e.message))}
  catch{fail('請求格式錯誤。')}
})
input.on('close',shutdown)
process.on('SIGTERM',shutdown)
process.stdout.on('error',shutdown)
