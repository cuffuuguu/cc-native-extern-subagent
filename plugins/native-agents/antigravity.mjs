import {spawn,spawnSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {existsSync,mkdtempSync,rmSync} from 'node:fs'
import {isAbsolute,join,relative} from 'node:path'
import {homedir,tmpdir} from 'node:os'
import {GeminiSession,modelSpec} from './acp-session.mjs'

const model=process.argv[2]
if(process.argv[3]!=='child')throw Error('Expected an Antigravity subagent')
modelSpec(model)
// Only Gemini may use a project. Other models offered through Google
// retain the original empty workspace. Never clean up a project path.
const project=model.startsWith('gemini-')
const mode=project?process.argv[5]:'default'
const workspace=process.argv[6]
if(project){
  if(process.argv[4]!=='--project'||!['default','auto'].includes(mode)||
    !workspace||!isAbsolute(workspace)||relative(process.cwd(),workspace)!=='')
    throw Error('Gemini 專案參數或工作目錄不符。')
}else if(process.argv.length!==4)throw Error('此 Google 模型只允許在暫存目錄工作。')
const exe=join(homedir(),'AppData','Local','agy','bin','agy.exe')
const allowed=/^(PATH|PATHEXT|SYSTEMROOT|COMSPEC|WINDIR|TEMP|TMP|USERPROFILE|HOME|HOMEDRIVE|HOMEPATH|USERNAME|USERDOMAIN|LOCALAPPDATA|APPDATA|PROGRAMDATA|PROGRAMFILES(\(X86\))?|SYSTEMDRIVE|LANG|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE)$/i
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>allowed.test(key)))
const check={cwd:tmpdir(),env,encoding:'utf8',timeout:18000,windowsHide:true,stdio:['ignore','pipe','pipe']}
const emit=m=>process.stdout.write(JSON.stringify(m)+'\n')
function account(){
  if(!existsSync(exe))throw Error('找不到 Google Antigravity CLI。請確認 agy 已安裝。')
  const {status,stdout,stderr}=spawnSync(exe,['login','--status'],check)
  if(status!==0||!/Google OAuth/i.test((stdout||'')+(stderr||'')))throw Error('請先用 Google 帳號登入 agy，不使用 API 金鑰。')
}
let acp,child,opening,timer,scratch,closing=false,ready=false
function deadline(ms){
  clearTimeout(timer)
  if(ms)timer=setTimeout(()=>fail(Error('Antigravity 連線逾時，工作階段已結束。')),ms)
}
function close(){
  if(closing)return
  closing=true
  deadline(0)
  acp?.close()
  child?.stdin.end()
  if(child&&child.exitCode===null)child.kill()
  if(scratch)try{rmSync(scratch,{recursive:true,force:true,maxRetries:3})}catch{}
  process.stdin.pause()
  setTimeout(()=>process.exit(),150).unref()
}
function fail(error){
  if(closing)return
  emit({kind:'error',message:error.code?'Antigravity 無法啟動或連線中斷。':String(error.message).slice(0,220)})
  close()
}
async function open(){
  modelSpec(model)
  deadline(60000)
  account()
  if(!project)scratch=mkdtempSync(join(tmpdir(),'gemini-worker-'))
  const cwd=project?process.cwd():scratch
  child=spawn(exe,['acp','--stdio','--include-default-customizations=false',...(project?['--sandbox']:[])],
    {cwd,env,shell:false,windowsHide:true,stdio:['pipe','pipe','ignore']})
  child.once('exit',()=>fail(Error('Antigravity CLI 已結束，請檢查登入與版本。')))
  child.once('error',fail)
  child.stdin.on('error',fail)
  acp=new GeminiSession({model,cwd,mode,servers:[],
    write:msg=>child.stdin.write(JSON.stringify(msg)+'\n'),
    emit:event=>{
      if(event.kind==='done'){
        deadline(0)
      }else if(ready&&acp.running&&!acp.cancelling)deadline(900000)
      emit(event)
    }})
  createInterface({input:child.stdout}).on('line',line=>{
    if(closing)return
    try{acp.receive(JSON.parse(line))}catch{fail(Error('Antigravity 通訊格式異常。'))}
  })
  await acp.open()
  ready=true
  if(project)emit({kind:'activity',text:'Gemini · 目前專案 · agy '+(mode==='auto'?'Auto':'Default')+' · 已要求終端沙箱'})
}
async function receive(m){
  if(closing)return
  if(m.kind==='prompt'||m.kind==='resume'||m.kind==='steer'){
    if(m.summaryOnly||(m.kind==='prompt'?!!opening:!opening))throw Error('沒有相符的 ACP 工作階段，未建立替代對話。')
    if(!opening)opening=open()
    await opening
    if(closing)return
    deadline(900000)
    const steering=m.kind==='steer'
    if(steering&&!acp.running)return
    const run=acp.prompt(m.text,steering)
    if(!steering)emit({kind:'ready'})
    else emit({kind:'activity',text:'已送出插話至同一個 agy 工作階段'})
    const started=await run
    if(!started&&!acp.running)deadline(0)
  }else if(m.kind==='cancel'){
    if(!ready)return fail(Error('已取消啟動。'))
    acp.cancel()
    deadline(15000)
  }else if(m.kind==='permission-result'){
    acp?.decide(m.ref,m.allowed)
  }else throw Error('Antigravity 不接受外部模型回合或 Claude 工具結果。')
}
{
  const input=createInterface({input:process.stdin})
  input.on('line',line=>{
    try{receive(JSON.parse(line)).catch(fail)}catch{fail(Error('無效的 ACP 本機指令。'))}
  })
  input.on('close',close)
  process.on('SIGTERM',close)
  process.stdout.on('error',close)
}
