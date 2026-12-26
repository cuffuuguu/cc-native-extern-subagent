import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawn,spawnSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

// Deterministic stdio fixtures. No provider accounts, network or credentials.
const linux={skip:process.platform!=='linux',timeout:25000}
function workspace(t){
  const dir=mkdtempSync(join(tmpdir(),'nes-linux-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const bin=join(dir,'local bin'),cwd=join(dir,'測試 project'),home=join(dir,'home')
  const env={HOME:home,PATH:bin+':/usr/bin:/bin',CODEX_HOME:join(home,'private-codex'),TMPDIR:dir}
  for(const path of [bin,cwd,env.CODEX_HOME])mkdirSync(path,{recursive:true})
  const install=(name,source)=>writeFileSync(join(bin,name),'#!'+process.execPath+'\n'+source,{mode:0o700})
  function launch(file,args,m){
    const path=fileURLToPath(new URL('./plugins/native-agents/'+file+'.mjs',import.meta.url))
    const p=spawnSync(process.execPath,[path,...args],{cwd,env,timeout:5000,encoding:'utf8',input:m?JSON.stringify(m)+'\n':''})
    assert.equal(p.status,0,p.stderr||p.error?.message)
    return p.stdout.trim().split('\n').map(line=>JSON.parse(line))
  }
  async function worker(file,args,prompts){
    const path=fileURLToPath(new URL('./plugins/native-agents/'+file+'.mjs',import.meta.url))
    const p=spawn(process.execPath,[path,...args],{cwd,env,stdio:['pipe','pipe','inherit'],timeout:13000})
    const closed=new Promise(resolve=>p.on('close',resolve))
    const lines=createInterface({input:p.stdout})[Symbol.asyncIterator]()
    const replies=[]
    try{
      for(const m of prompts){
        p.stdin.write(JSON.stringify(m)+'\n')
        let answer=''
        for(;;){
          const line=await lines.next()
          assert.ok(!line.done,'Agent ended unexpectedly')
          const part=JSON.parse(line.value)
          if(part.kind==='error')throw Error(part.message)
          if(part.kind==='done')break
          if(part.kind==='text')answer+=part.text
        }
        replies.push(answer)
      }
      return replies
    }finally{p.stdin.end();await closed}
  }
  return {cwd,env,install,launch,worker}
}
test('Linux inventory uses CODEX_HOME and executable agy on PATH without shell expansion',linux,t=>{
  const {env,launch,install}=workspace(t)
  writeFileSync(join(env.CODEX_HOME,'models_cache.json'),JSON.stringify({models:[
    {slug:'gpt-6-luna',visibility:'list',service_tiers:[{id:'priority'}]},
    {slug:'internal',visibility:'hide'}
  ]}))
  install('agy',`if(process.argv[2]!=='models')process.exit(1)
console.log('gemini-helium-low\\tGemini Helium (Low)')`)
  const [catalog]=launch('inventory',['--agy'])
  assert.deepEqual(catalog.codex.map(m=>[m.id,m.speeds]),[['gpt-6-luna',['priority']]])
  assert.deepEqual(catalog.agy.map(m=>m.id),['gemini-helium-low'])
})
test('Codex on Linux validates sandbox then sends each speed only on its own turn',linux,async t=>{
  const {env,install,worker}=workspace(t)
  writeFileSync(join(env.CODEX_HOME,'models_cache.json'),JSON.stringify({models:[
    {slug:'gpt-sample',supported_reasoning_levels:[{effort:'high'}],visibility:'list',service_tiers:[{id:'priority'},{id:'ultrafast'}]}
  ]}))
  install('codex',`const args=process.argv.slice(2)
if(args.includes('mcp')){console.log('[]');process.exit(0)}
if(args[0]==='sandbox')process.exit(args.join(' ')==='sandbox -- /usr/bin/true'?0:1)
if(args[0]!=='app-server'||!args.includes('--stdio'))process.exit(2)
const emit=x=>console.log(JSON.stringify(x))
let serial=0
require('readline').createInterface({input:process.stdin}).on('line',s=>{
 const {method,id,params:p}=JSON.parse(s)
 const reply=result=>emit({id,result})
 if(method==='initialize')reply({})
 else if(method==='initialized')return
 else if(method==='account/read')reply({account:{type:'chatgpt'}})
 else if(method==='configRequirements/read')reply({requirements:null})
 else if(method==='mcpServerStatus/list')reply({data:[]})
 else if(method==='thread/start')reply({...p,thread:{id:'worker'},sandbox:{type:'workspaceWrite',writableRoots:[],networkAccess:false}})
 else if(method==='turn/interrupt')return
 else if(method==='turn/start'){
   const turn={id:'turn'+String(++serial)},threadId=p.threadId
   reply({turn})
   emit({method:'turn/started',params:{threadId,turn}})
   const delta=JSON.stringify([threadId,p.serviceTierForTurn||'inherit',p.approvalsReviewer,p.effort])
   emit({method:'item/agentMessage/delta',params:{threadId,turnId:turn.id,itemId:'msg',delta}})
   emit({method:'turn/completed',params:{threadId,turn:{...turn,status:'completed'}}})
 }else reply(null)
})`)
  const speeds=['fast','ultrafast','default','inherit']
  const responses=await worker('bridge',['gpt-sample','child'],speeds.map((speed,i)=>({kind:i?'resume':'prompt',text:'test',effort:'high',speed})))
  assert.deepEqual(responses.map(x=>JSON.parse(x)),['priority','ultrafast','default','inherit'].map(v=>['worker',v,'auto_review','high']))
})
test('Linux agy launches ACP with the project sandbox, keeps the selected mode and resumes',linux,async t=>{
  const {cwd,worker,install}=workspace(t)
  install('agy',`const args=process.argv.slice(2)
if(args.join(' ')==='login --status'){console.log('Google OAuth');process.exit(0)}
if(args[0]!=='acp'||!args.includes('--sandbox')||!args.includes('--stdio'))process.exit(2)
const opts=[['mode','default','auto'],['model','gemini-helium'],['thought_level','low','high']]
const configOptions=opts.map(([id,...values])=>({id,currentValue:values[0],options:values.map(value=>({value}))}))
let count=0
const emit=x=>console.log(JSON.stringify(x))
require('readline').createInterface({input:process.stdin}).on('line',s=>{
 const {id,method,params:p}=JSON.parse(s)
 const reply=result=>emit({id,result})
 if(method==='initialize')reply({protocolVersion:1})
 else if(method==='session/new'){
   if(p.cwd!==process.cwd()||p.mcpServers.length||count++)process.exit(3)
   reply({configOptions,sessionId:'one'})
 }else if(method==='session/set_config_option'){
   configOptions.find(o=>o.id===p.configId).currentValue=p.value
   reply({configOptions})
 }else if(method==='session/prompt'){
   if(configOptions[2].currentValue!=='high')process.exit(7)
   const text=p.sessionId+' '+configOptions[0].currentValue+' '+p.prompt[0].text
   emit({method:'session/update',params:{sessionId:p.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text}}}})
   reply({stopReason:'end_turn'})
 }else process.exit(4)
})`)
  const answers=await worker('antigravity',['gemini-helium-high','child','--project','auto',cwd],
    [{kind:'prompt',text:'first'},{kind:'resume',text:'again'}])
  assert.deepEqual(answers,['one auto first','one auto again'])
})
