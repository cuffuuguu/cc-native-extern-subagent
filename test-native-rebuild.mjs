// Offline end-to-end check. Use Claude Code's actual Agent and SDK stream,
// the production hooks, synthetic local providers and a scripted coordinator.
// No installed plugin, provider login, model call or real project is needed.
import {mkdtempSync,writeFileSync,copyFileSync,mkdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import assert from 'node:assert/strict'
import {once} from 'node:events'

const root=mkdtempSync(join(tmpdir(),'nes-stream-test-'))
const dir=join(root,'plugin')
const write=(file,text)=>writeFileSync(join(dir,file),text)
const coordinator=String.raw`export function register(on){
  let launched=false,reported='',continued=false
  on('agent.report',async ($,e,next)=>{const result=await next(e);if(!reported)reported=e.agentId;return result})
  on('turn.step',async function*($,e,next){
    if(e.agentId)return yield* next(e)
    const {turnId,index}=e
    let answer='',toolUses=[],stopReason='end_turn'
    if(!launched){
      launched=true
      const input={subagent_type:'native-extern-subagent:agy-test',description:'local test',prompt:'TEST'}
      yield {kind:'tool',index:0,name:'Agent',id:'toolu_probe'}
      yield {kind:'input',index:0,json:JSON.stringify(input)}
      toolUses=[{name:'Agent',input}]
      stopReason='tool_use'
    }else{
      if(!continued&&reported){continued=true;await $.session.send({to:{agentId:reported},text:'CONTINUE_42'})}
      answer='OK'
      yield {kind:'text',index:0,text:answer}
    }
    yield {kind:'stop',stopReason,usage:null}
    return {turnId,index,answer,toolUses,stopReason,usage:null}
  })
}`
const transport=String.raw`import {createInterface} from 'node:readline'
const send=data=>console.log(JSON.stringify(data))
let started=false
createInterface({input:process.stdin}).on('line',line=>{
  const m=JSON.parse(line)
  if(started||m.kind!=='prompt')throw Error('No resume RPC on new worker')
  if(m.text.includes('CONTINUE_42')){send({kind:'ready'});send({kind:'text',text:m.text.includes('END_42')?'REBUILT_OK':'MISSING_HISTORY'});send({kind:'done'});return}
  started=true
  send({kind:'ready'})
  const update=text=>{
    send({kind:'text',text})
    send({kind:'activity',boundary:true,text:'hidden command'})
  }
  update('START_42')
  setTimeout(()=>update('MID_42'),1800)
  setTimeout(()=>{send({kind:'text',text:'END_42'});send({kind:'done'})},3600)
})`
try{
  for(const folder of ['plugin/hooks','plugin/.claude-plugin','driver/.claude-plugin','driver/hooks','home','work'])mkdirSync(join(root,folder),{recursive:true})
  copyFileSync(new URL('./plugins/native-agents/hooks/register.js',import.meta.url),join(dir,'hooks/register.js'))
  write('.claude-plugin/plugin.json',JSON.stringify({name:'native-extern-subagent',version:'0.0.1'}))
  write('hooks/hooks.json',JSON.stringify({modules:['./register.js']}))
  const driver=join(root,'driver')
  writeFileSync(join(driver,'.claude-plugin/plugin.json'),JSON.stringify({name:'stream-driver',version:'0.0.1'}))
  writeFileSync(join(driver,'hooks/hooks.json'),JSON.stringify({modules:['./driver.js']}))
  writeFileSync(join(driver,'hooks/driver.js'),coordinator)
  write('inventory.mjs',"console.log(JSON.stringify({codex:[],agy:[{name:'agy-test',id:'claude-test',label:'Claude Test'}]}))")
  write('antigravity.mjs',transport)
  const env={...process.env,CLAUDE_CONFIG_DIR:join(root,'home'),CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1'}
  for(const key of Object.keys(env))if(/^(?:ANTHROPIC_|CLAUDE_CODE_(?:OAUTH|USE_)|OPENAI_|GEMINI_)/.test(key))delete env[key]
  const p=spawn(process.argv[2]||'claude',['--plugin-dir',dir,'--plugin-dir',driver,'--verbose','--output-format','stream-json','--max-turns','6','-p','Run local progress display fixture'],{
    cwd:join(root,'work'),windowsHide:true,env,stdio:['ignore','pipe','inherit'],timeout:90000})
  const closed=once(p,'close')
  const times=[],acks=[],errors=[]
  let restored=false, originalId
  const start=Date.now()
  for await(const line of createInterface({input:p.stdout})){
    const msg=JSON.parse(line)
    if(msg.type==='system'&&msg.subtype==='permission_denied')errors.push('permission denied')
    if(!Array.isArray(msg.message?.content))continue
    for(const block of msg.message.content){
      if(block.is_error)errors.push(String(block.content).slice(0,140))
      if(block.type==='text'&&msg.agent_id&&block.text.includes('START_42'))originalId=msg.agent_id
      if(block.type==='text'&&block.text.includes('REBUILT_OK')){
        assert.ok(originalId&&originalId===msg.agent_id)
        assert.match(block.text,/由 Claude 紀錄續跑/)
        restored=true
      }
      if(block.type==='text'&&block.text.includes('已停止'))errors.push(block.text.slice(-190))
      if(msg.parent_tool_use_id!=='toolu_probe')continue
      if(block.type==='tool_result'&&block.tool_use_id?.startsWith('toolu_progress_'))acks.push(block.content)
      if(block.type!=='text')continue
      for(const key of ['START_42','MID_42','END_42'])if(block.text.includes(key)&&!times.some(t=>t.key===key)){
        const ms=Date.now()-start
        times.push({key,ms})
        console.log(key,ms+'ms')
      }
    }
  }
  assert.equal((await closed)[0],0)
  assert.deepEqual(errors,[])
  assert.deepEqual(times.map(t=>t.key),['START_42','MID_42','END_42'])
  assert.ok(times[1].ms-times[0].ms>750&&times[2].ms-times[1].ms>750,'Host buffered child messages')
  assert.deepEqual(acks,['已接收進度','已接收進度'])
  assert.equal(restored,true,'The new worker must receive only its own previous child transcript')
  console.log('PASS: fresh worker rebuilt context from Claude subagent transcript')
}finally{
  rmSync(root,{recursive:true,force:true,maxRetries:3})
}
