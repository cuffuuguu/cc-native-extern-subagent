import {test} from 'node:test'
import assert from 'node:assert/strict'
import {register} from './plugins/native-agents/hooks/register.js'
import {codexRows,agyRows,speedOptions,codexEffort,effortOptions} from './plugins/native-agents/inventory.mjs'
import {speedFields} from './plugins/native-agents/speed.mjs'
import {runtimeEnv,linuxBinary,verifySandbox} from './plugins/native-agents/runtime.mjs'
import {threadOptions,assertPolicy,checkInventory,disableServers,progressTracker} from './plugins/native-agents/codex-policy.mjs'
import {GeminiSession} from './plugins/native-agents/acp-session.mjs'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {mkdtempSync,rmdirSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'

function fixture(real=false,stream=false){
  const hooks={},agents=[],sent=[],opened=[],closed=[],queue=new Map(),procs=new Map(),rows=[]
  const root=fileURLToPath(new URL('./plugins/native-agents',import.meta.url))
  const questions=[],choices=[],notices=[]
  const engine={mode:undefined,inventory:{
    codex:codexRows(['gpt-6.3-astra','gpt-6-luna'].map(slug=>({slug,visibility:'list',supported_reasoning_levels:['low','medium','high','xhigh','max'].map(effort=>({effort}))}))),
    agy:agyRows('gemini-4-neon-low\tGemini Neon (Low)\ngemini-4-carbon-low\tGemini Carbon (Low)\ngemini-helium-low\tGemini Helium (Low)\ngemini-helium-medium\tGemini Helium (Medium)\ngemini-helium-high\tGemini Helium (High)\ngemini-4-hydrogen-low\tGemini Hydrogen (Low)')
  }}
  const testProject=real?mkdtempSync(join(tmpdir(),'agy-workspace-')):root
  const $={plugin:{root},tool:stream?{register:async spec=>({tool:'mcp__native-extern-subagent__'+spec.name})}:undefined,store:new Map(),session:{messages:async ({agentId})=>agentId?(engine.history??[{role:'user',text:'Earlier task'},{role:'assistant',text:'Previous answer'}]):[],cwd:async()=>engine.cwd||testProject,version:async()=>({version:engine.version||'2.1.358'}),
    append:async m=>engine.denyNotices?{deny:'unavailable'}:notices.push(m),usage:async()=>({context:{breakdown:{agents:engine.custom||[]}}})},agent:{register:async a=>agents.push(a),list:async()=>rows},
    state:{get:async ref=>{
      assert.deepEqual(ref,{plugin:'engine',key:'mode'})
      if(engine.error)throw Error('unavailable')
      return {value:engine.mode,version:1}
    }},
    command:{register:async()=>{}},ui:{resolve:()=>({Box:p=>p,Text:p=>p,Button:p=>p}),invalidate:()=>{},ask:async question=>{
      questions.push(question)
      return choices.shift()??(question.startsWith('Gemini · Google Antigravity')?'Auto（這次）':
        question.includes('OpenAI Auto-review')?'允許這一次':'拒絕')
    }},
    process:{
      run:async()=>({stdout:JSON.stringify(engine.inventory)}),
      async open({argv,env,cwd:requested}){
        const token=opened.push(argv)
        if(real){
          assert.equal(requested,testProject)
          const cwd=argv.includes('--project')?testProject:mkdtempSync(join(tmpdir(),'agents-smoke-'))
          const p=spawn(process.execPath,argv.slice(1),{cwd,env:{...process.env,...env},windowsHide:true,stdio:['pipe','pipe','ignore']})
          const timer=setTimeout(()=>{p.stdin.end();p.stdout.destroy()},100000)
          p.once('close',()=>{clearTimeout(timer);try{rmdirSync(cwd)}catch{}})
          procs.set(token,{p,cwd,lines:createInterface({input:p.stdout})[Symbol.asyncIterator]()})
        }
        return {token}
      },
      async send({token,text}){
        const m=JSON.parse(text)
        sent.push({token,...m})
        if(real)procs.get(token).p.stdin.write(text)
      },
      async read({token}){
        if(real){
          const r=await procs.get(token).lines.next()
          if(!r.done&&engine.observe)await engine.observe(JSON.parse(r.value))
          return r.done?{exit:{code:1}}:{stream:'stdout',text:r.value+'\n'}
        }
        const m=(queue.get(token)??queue.get(opened[token-1][2]))?.shift()
        return m?{stream:'stdout',text:JSON.stringify(m)+'\n'}:{exit:{code:1}}
      },
      async close({token}){closed.push(token);if(engine.holdClose)await engine.holdClose(token);procs.get(token)?.p.stdin.end()}
    }}
  register((event,...args)=>{hooks[event==='tool.call'&&args[0]?.tool===progressTool?'progress.call':args[0]?.command||args[0]?.component||event]=args.at(-1)})
  let ready
  const run=async(name,e={},next=x=>x)=>{
    if(!ready)ready=hooks['session.start']($,{},x=>x)
    await ready
    if(name!=='session.start'){
      const value=await hooks[name]($,e,next)
      if(real&&name==='session.end')try{rmdirSync(testProject)}catch{}
      return value
    }
  }
  const start=async(id,type,prompt,mode='auto',effort)=>{
    const tool_use_id='call-'+id
    const result=await run('tool.call',{tool:'Agent',tool_use_id,subagent_type:type,effort},()=>
      run('agent.spawn',{prompt,subagentType:type,tool_use_id,permissionMode:mode},()=>({agentId:id})))
    if(result.deny)throw Error(result.deny)
    const e={agentId:id,turnId:'turn-'+id,index:0,text:'NEVER RELAY PARENT CONTEXT'}
    await run('turn.start',e)
    return e
  }
  const step=e=>hooks['turn.step']($,e,async function*(){yield {kind:'text',text:'native'}})
  const collect=async e=>{const out=[];for await(const chunk of step(e))out.push(chunk);return out}
  return {restart:()=>hooks['session.start']($,{},e=>e),hooks,agents,opened,closed,sent,queue,run,start,collect,step,questions,choices,engine,rows,procs,store:$.store,testProject,notices}
}
const luna='native-extern-subagent:gpt-luna',helium='native-extern-subagent:gemini-helium'
const progressTool='mcp__native-extern-subagent__progress'
const ack=(f,e,id)=>f.run('progress.call',{agentId:e.agentId,tool:progressTool,tool_use_id:id})
async function runNativeSteps(f,e,onFirstProgress){
  const steps=[]
  for(let index=0;index<30;index++){
    const out=await f.collect({...e,index})
    steps.push(out)
    const tool=out.find(p=>p.kind==='tool')
    if(tool?.name!==progressTool)return steps
    if(index===0&&onFirstProgress){await onFirstProgress();continue}
    assert.equal((await ack(f,e,tool.id)).result,'已接收進度')
  }
  assert.fail('Repeated progress without completion')
}
// Same delivery shape as a pasted, human-authored instruction during a
// running turn. The host can skip the pending progress tool in its favor.
function panelDelivery(agentId,text,uuid='panel-1'){
  const framed='<system-reminder id="abc123">\nThe user sent a new message while you were working:\n\n\n<pasted_content id="fd4a">\n'+text+'\n</pasted_content id="fd4a">\n\n\nThis is how Claude Code surfaces messages the user sends mid-turn — within the running turn, often alongside the next tool result, rather than as a separate conversation turn. Address the message above as you continue this turn.\n</system-reminder>'
  return {agentId,uuid,door:'delivery',origin:{kind:'composer'},message:{type:'attachment',name:'queued_command',content:[{type:'text',text:framed}]}}
}
test('Two panel pastes route once, resume after preempted receipts, and keep stage 4 separate from stage 5',async()=>{
  const f=fixture(false,true)
  const both=[await f.start('left',luna,'test'),await f.start('right',helium,'test')]
  for(const [i,e] of both.entries()){
    const boundary=i?{kind:'activity',boundary:true}:{kind:'messageEnd',phase:'commentary'}
    f.queue.set(i+1,[{kind:'ready'},{kind:'text',text:'stage 3'},boundary,
      {kind:'text',text:'stage 4'},boundary,{kind:'text',text:'stage 5'},{kind:'done'}])
    assert.ok((await f.collect(e)).some(p=>p.name===progressTool))
  }
  for(const [i,e] of both.entries()){
    const paste=panelDelivery(e.agentId,i?'改成西瓜':'改成鳳梨')
    assert.equal(await f.run('session.append',paste),paste)
    await f.run('session.append',paste)
    const updates=await f.collect({...e,index:1})
    assert.equal(updates[0].text,'stage 4')
    const receipt=updates.find(t=>t.name===progressTool)
    assert.ok(receipt)
    await ack(f,e,receipt.id)
    assert.equal(handback(await f.collect({...e,index:2})),'stage 5')
    await f.run('turn.complete',e)
    await f.run('session.append',{...paste,uuid:'late'})
  }
  assert.deepEqual(f.sent.filter(m=>m.kind==='steer').map(m=>[m.token,m.text]),[[1,'改成鳳梨'],[2,'改成西瓜']])
  assert.equal(f.opened.length,2)
})
test('Only addressed human text is forwarded. Reject system, model, plugin, unknown, media and meta deliveries',async()=>{
  const f=fixture(false,true),e=await f.start('current',luna,'task')
  f.queue.set(1,[{kind:'ready'},{kind:'text',text:'first'},{kind:'messageEnd',phase:'commentary'}])
  await f.collect(e)
  const input=panelDelivery(e.agentId,'hello')
  const fire=patch=>f.run('session.append',{...input,uuid:randomUUID(),...patch})
  for(const kind of ['peer','coordinator','model','plugin','engine','unclassified','task-notification'])
    await fire({origin:{kind}})
  for(const agentId of ['other',undefined])await fire({agentId})
  for(const patch of [{isMeta:true},{name:'other'},{type:'system'},{content:[{type:'image'}]}])
    await fire({message:{...input.message,...patch}})
  assert.equal(f.sent.length,1)
  await fire({message:{...input.message,content:[{type:'text',text:'typed message'}]}})
  assert.deepEqual(f.sent.map(x=>x.text),['task','typed message'])
})
test('Parallel native receipts stay bound to their child and cannot perform a project action',async()=>{
  const f=fixture(false,true)
  const one=await f.start('first',luna,'test')
  const two=await f.start('second',helium,'test')
  for(const token of [1,2])f.queue.set(token,[{kind:'ready'},{kind:'text',text:'work'+token},{kind:'activity',boundary:true,text:'hidden command'},{kind:'text',text:'end'+token},{kind:'done'}])
  const [a,b]=await Promise.all([f.collect(one),f.collect(two)])
  assert.equal(f.questions.length,2)
  const id=a.find(p=>p.name===progressTool).id
  assert.ok((await ack(f,two,id)).deny)
  assert.equal((await ack(f,one,id)).result,'已接收進度')
  assert.ok((await ack(f,one,id)).deny)
  assert.equal((await ack(f,two,b.find(p=>p.name===progressTool).id)).result,'已接收進度')
  assert.equal(handback(await f.collect({...one,index:1})),'end1')
  assert.equal(handback(await f.collect({...two,index:1})),'end2')
  assert.equal(f.questions.length,2)
  assert.deepEqual(f.sent.map(m=>m.kind),['prompt','prompt'])
  assert.equal(f.notices.length,0)
})
test('Gemini permission after a progress boundary is handled once and defaults to rejection',async()=>{
  const f=fixture(false,true)
  const e=await f.start('permission',helium,'test')
  f.queue.set(1,[{kind:'ready'},{kind:'text',text:'checking'},{kind:'permission',ref:'p1',detail:'demo'},{kind:'text',text:'declined'},{kind:'done'}])
  const steps=await runNativeSteps(f,e)
  assert.equal(steps.length,2)
  assert.equal(f.questions.length,2)
  assert.equal(handback(steps[1]),'declined')
  assert.deepEqual(f.sent.map(m=>[m.kind,m.allowed]),[['prompt',undefined],['permission-result',false]])
})
test('Stopping between steps closes the worker and a stale progress receipt is refused',async()=>{
  const f=fixture(false,true),e=await f.start('stop',luna,'task')
  f.queue.set(1,[{kind:'ready'},{kind:'text',text:'checking'},{kind:'messageEnd',phase:'commentary'}])
  const out=await f.collect(e)
  await f.run('turn.complete',{...e,isAborted:true})
  assert.ok((await ack(f,e,out.find(p=>p.name===progressTool).id)).deny)
  assert.deepEqual(f.sent.map(m=>m.kind),['prompt','cancel'])
  assert.deepEqual(f.closed,[1])
})
test('No receipt from host degrades to buffered output without relaunching',async()=>{
  const f=fixture(false,true),e=await f.start('unack',luna,'task')
  f.queue.set(1,[{kind:'ready'},{kind:'text',text:'first'},{kind:'messageEnd',phase:'commentary'},{kind:'text',text:'second'},{kind:'messageEnd',phase:'commentary'},{kind:'text',text:'ok'},{kind:'messageEnd',phase:'final_answer'},{kind:'done'}])
  assert.ok((await f.collect(e)).some(t=>t.name===progressTool))
  assert.equal(handback(await f.collect({...e,index:1})),'ok')
  assert.equal(f.sent.length,1)
  assert.equal(f.opened.length,1)
})
test('Effort comes only from the provider catalog and the native Agent options',()=>{
  assert.deepEqual(effortOptions({supportedReasoningEfforts:[{reasoningEffort:'medium'},{reasoningEffort:'high'},'ultra','persistent','high']}),['medium','high'])
  const m={id:'gpt-6-luna',efforts:['low','medium']}
  assert.equal(codexEffort(m),'low')
  assert.equal(codexEffort({...m,efforts:['medium']}),undefined)
  assert.throws(()=>codexEffort(m,'high'),/未提供/)
  assert.throws(()=>codexEffort(undefined,'medium'),/目錄/)
  const [g]=agyRows('gemini-test-xhigh\tGemini Test (XHigh)\ngemini-test-low\tGemini Test (Low)')
  assert.equal(g.id,'gemini-test-low')
  assert.deepEqual(g.variants,{low:'gemini-test-low',xhigh:'gemini-test-xhigh'})
})

test('Same-model calls are independent, keep their own effort and ignore parent turn defaults',async()=>{
  const f=fixture()
  const calls=await Promise.all(['low','max',undefined].map((v,i)=>f.start('same'+i,luna,'task'+i,'auto',v)))
  for(const e of calls.reverse()){
    f.queue.set('gpt-6-luna',[{kind:'ready'},{kind:'text',text:'ok'},{kind:'done'}])
    await f.collect({...e,effort:'high'})
  }
  assert.deepEqual(f.sent.map(m=>[m.text,m.effort]),[['task2',undefined],['task1','max'],['task0','low']])
  assert.match((await f.run('agent.spawn',{resume:{agentId:'same0'},subagentType:luna,effort:'high'})).deny,/原推理/)
  assert.equal((await f.run('agent.spawn',{subagentType:'Explore',effort:'max'})).effort,'max')
})

test('Invalid effort or a mismatched Google model variant fails before authorization',async()=>{
  const f=fixture()
  f.engine.inventory.agy.find(m=>m.name==='gemini-helium').variants.high='gemini-other-high'
  await assert.rejects(f.start('a',helium,'test','auto','high'),/low \/ medium/)
  await assert.rejects(f.start('b',luna,'test','auto','ultra'),/不支援/)
  assert.match((await f.run('all-agents')).text,/推理 low \/ medium/)
  assert.ok(f.agents.some(a=>a.name==='gemini-helium'&&a.description.includes('low, medium.')))
  f.rows.push({id:'early',type:helium,effort:'max'})
  const e={agentId:'early',turnId:'early',index:0,text:'test'}
  await f.run('turn.start',e)
  assert.match((await f.collect(e))[0].text,/不支援/)
  assert.equal(f.opened.length+f.questions.length,0)
})

for(const type of [luna,helium])test(type+' posts short public messages in its own transcript before the next tool and final answer',async()=>{
  const f=fixture(),id='child-abcdef'
  const e=await f.start(id,type,'task','auto','high')
  const tool={kind:'activity',boundary:true,text:'Codex 命令 · 已提出'}
  const events=[{kind:'ready'},{kind:'text',text:'正在核對'},{kind:'text',text:'測試結果。'},
    ...(type===luna?[{kind:'messageEnd',phase:'commentary'}]:[]),
    tool,{kind:'activity',text:'Codex 命令 · 完成 · exit 0'},{kind:'text',text:'第二段。'},
    tool,{kind:'text',text:'結果正確。'},...(type===luna?[{kind:'messageEnd',phase:'final_answer'}]:[]),{kind:'done'}]
  f.queue.set(1,events)
  const stream=f.step(e)
  const props={id,model:'host',label:'host',description:'test project'}
  const row=async p=>(await f.run('AgentRow',{props:p})).props
  const chunks=[]
  for await(const part of stream){
    chunks.push(part)
    if(part.text==='測試結果。'){
      const running=await row(props)
      assert.equal(running.model,'host')
      assert.match(running.label,/high/)
      assert.match(running.body,/正在核對測試結果。/)
      assert.equal((await row({...props,isHidden:true})).label,'host')
      assert.equal((await row({...props,id:'unrelated'})).label,'host')
      assert.equal((await row({...props,taskStatus:'stopped'})).label,'host')
    }
    if(part.text==='第二段。'){
      assert.equal(f.notices.length,1)
      assert.equal(f.notices[0].agentId,id)
      assert.equal(f.notices[0].message.type,'system')
      assert.match(f.notices[0].message.content[0].text,/high.*正在核對測試結果。/)
      assert.equal(events.at(-1).kind,'done')
    }
  }
  assert.equal(f.notices.length,2)
  assert.match(f.notices[1].message.content[0].text,/第二段。/)
  assert.doesNotMatch(JSON.stringify([chunks,f.notices]),/命令|exit 0/)
  if(type===luna)assert.equal(handback(chunks),'結果正確。')
  assert.equal((await row(props)).label,'host')
})
test('19 parallel agents never draw over the main prompt and never exchange updates',async()=>{
  const f=fixture()
  const tasks=await Promise.all(Array.from({length:19},(_,i)=>f.start('agent-'+i,i%2?luna:helium,'task')))
  assert.equal(f.hooks.AbovePrompt,undefined)
  for(let i=0;i<tasks.length;i++)f.queue.set(i+1,[{kind:'ready'},{kind:'text',text:'Working '+i},{kind:'activity',boundary:true,text:'command'},{kind:'text',text:'ok'},{kind:'done'}])
  const streams=tasks.map(e=>f.step(e))
  for(const stream of streams)await stream.next()
  await Promise.all(streams.map(async stream=>{for await(const _ of stream){}}))
  assert.equal(f.notices.length,19)
  for(const n of f.notices)assert.ok(n.message.content[0].text.endsWith('Working '+n.agentId.slice(6)))
  assert.match((await f.run('native-extern-subagent')).text,/目前沒有執行中/)
})
test('Unsupported client notices keep the live task row and expose a delivery warning in status',async()=>{
  const f=fixture()
  f.engine.denyNotices=true
  f.engine.version='2.2.999'
  const e=await f.start('unsupported',luna,'task')
  f.queue.set(1,[{kind:'ready'},{kind:'text',text:'checking now'},{kind:'messageEnd',phase:'commentary'},{kind:'text',text:'42'},{kind:'messageEnd',phase:'final_answer'},{kind:'done'}])
  const out=[]
  for await(const p of f.step(e)){
    out.push(p)
    if(p.text==='\n\n'){
      const status=await f.run('native-extern-subagent')
      assert.match(status.text,/2.2.999 尚未驗證/)
      assert.match(status.text,/checking now（子代理通知未送達）/)
      const row=await f.run('AgentRow',{props:{id:e.agentId}})
      assert.match(row.props.body,/checking now/)
    }
  }
  assert.equal(handback(out),'42')
})
test('A final-only answer does not generate a progress notice',async()=>{
  const f=fixture(),e=await f.start('final',luna,'task')
  f.queue.set(1,[{kind:'ready'},{kind:'text',text:'42'},{kind:'messageEnd',phase:'final_answer'},{kind:'activity',text:'tool count'},{kind:'done'}])
  assert.equal(handback(await f.collect(e)),'42')
  assert.equal(f.notices.length,0)
})
test('Remind once in the existing Codex authorization, without setting a speed or prompting agy',async()=>{
  const f=fixture()
  const status=async()=> (await f.run('native-extern-subagent',{args:'status'})).text
  assert.match(await status(),/請務必.*\/codex-speed default/)
  const select=args=>f.run('codex-speed',{args,origin:{kind:'composer'}})
  await select('')
  await select('ultrafast') // not supported in this catalog
  const run=async(id,type)=>{
    const e=await f.start(id,type,'test')
    f.queue.set(f.opened.length+1,[{kind:'text',text:'ok'},{kind:'done'}])
    await f.collect(e)
    await f.run('turn.complete',e)
  }
  await run('g',helium)
  await run('a',luna)
  await run('b',luna)
  assert.deepEqual(f.questions.map(q=>q.includes('/codex-speed default')),[false,true,false])
  assert.ok(f.sent.every(m=>m.speed===undefined))
  await f.restart()
  assert.match(await status(),/請務必/)
})
for(const speed of ['default','inherit'])test('Explicit '+speed+' suppresses the first Codex speed reminder',async()=>{
  const f=fixture()
  await f.run('codex-speed',{args:speed,origin:{kind:'composer'}})
  const e=await f.start('a',luna,'test')
  f.queue.set(1,[{kind:'text',text:'ok'},{kind:'done'}])
  await f.collect(e)
  assert.equal(f.questions.length,1)
  assert.doesNotMatch(f.questions[0],/\/codex-speed/)
  assert.doesNotMatch((await f.run('native-extern-subagent')).text,/請務必/)
  assert.equal(f.sent[0].speed,speed==='inherit'?undefined:'default')
})
test('Speed is an opt-in Codex-only per-turn choice. Active turns and agy keep their settings',async()=>{
  const f=fixture()
  f.engine.inventory.codex=codexRows([
    {slug:'gpt-6-luna',visibility:'list',service_tiers:[{id:'priority'}]},
    {slug:'gpt-6.3-astra',visibility:'list',service_tiers:[{id:'priority'},{id:'ultrafast'}]}
  ])
  const choose=async(args,kind='composer')=>(await f.run('codex-speed',{args,origin:{kind}})).text
  assert.match(await choose(''),/沿用 Codex/)
  await choose('fast','coordinator')
  assert.match(await choose('status'),/沿用 Codex/)
  const active=await f.start('a',luna,'before')
  assert.match(await choose('FAST'),/^Codex 速度 · Fast/)
  f.queue.set(1,[{kind:'text',text:'ok'},{kind:'done'}])
  await f.collect(active)
  assert.equal(f.sent[0].speed,undefined)
  await f.run('turn.complete',active)
  f.engine.mode='auto'
  const resume={...active,turnId:'next',text:'after'}
  await f.run('turn.start',resume)
  f.queue.set(2,[{kind:'text',text:'ok'},{kind:'done'}])
  await f.collect(resume)
  assert.equal(f.sent.at(-1).speed,'fast')
  assert.equal(f.sent.at(-1).kind,'prompt')
  await f.run('turn.complete',resume)
  assert.match(await choose('Ultra Fast'),/^Codex 速度 · Ultrafast/)
  const blocked=await f.run('agent.spawn',{subagentType:luna},()=>assert.fail('unsupported dispatch'))
  assert.match(blocked.deny,/Ultrafast/)
  const g=await f.start('b',helium,'google')
  f.queue.set(3,[{kind:'ready'},{kind:'text',text:'ok'},{kind:'done'}])
  await f.collect(g)
  assert.equal(f.sent.at(-1).speed,undefined)
  assert.equal(f.opened[1][0],process.platform==='win32'?'node.exe':'node')
  assert.match(await choose('default'),/^Codex 速度 · Standard/)
  assert.match(await choose('inherit'),/^Codex 速度 · 沿用/)
  assert.match(await choose('ultra'),/請使用/)
})
test('Speed fields use server tier IDs without changing effort or overriding administrative restrictions',async()=>{
  const model={speeds:speedOptions({service_tiers:[{id:'priority'},{id:'ultrafast'}]})}
  assert.deepEqual(speedOptions({additional_speed_tiers:['fast','ultrafast','unsupported']}),['fast','ultrafast'])
  const open=async(method)=>{assert.equal(method,'configRequirements/read');return {requirements:null}}
  assert.deepEqual(await speedFields(undefined,model),{})
  assert.deepEqual(await speedFields('default',model),{serviceTierForTurn:'default'})
  assert.deepEqual(await speedFields('fast',model,open),{serviceTierForTurn:'priority'})
  assert.deepEqual(await speedFields('ultrafast',model,open),{serviceTierForTurn:'ultrafast'})
  const policy=async()=>({requirements:{featureRequirements:{ultrafast_mode:false}},supportsIndependentSpeedModes:true})
  await assert.rejects(speedFields('ultrafast',model,policy))
  await assert.rejects(speedFields('ultrafast',model,async()=>({requirements:{featureRequirements:{fast_mode:false}}})))
  await assert.rejects(speedFields('fast',{},open))
  await assert.rejects(speedFields('ultra',model,open))
})
test('Linux native launch path excludes relative paths, Windows shims and API-key environment variables',()=>{
  const env=runtimeEnv('agy','linux',{PATH:'.:/usr/bin::/mnt/e/tools:local',DBUS_SESSION_BUS_ADDRESS:'local',GOOGLE_API_KEY:'dummy',OPENAI_API_KEY:'dummy',NODE_OPTIONS:'unwanted',CODEX_HOME:'/different'})
  assert.equal(env.DBUS_SESSION_BUS_ADDRESS,'local')
  for(const key of ['OPENAI_API_KEY','GOOGLE_API_KEY','NODE_OPTIONS','CODEX_HOME'])assert.ok(!(key in env))
  assert.ok(!env.PATH.split(':').some(d=>!d.startsWith('/')||d.startsWith('/mnt/e/')))
  assert.throws(()=>linuxBinary('codex',{PATH:'relative:.'}))
  assert.throws(()=>runtimeEnv('codex','unsupported'))
})
test('Sandbox checks use the right OS and fail closed',async()=>{
  const no=()=>assert.fail('wrong platform')
  await verifySandbox(async method=>{assert.equal(method,'windowsSandbox/readiness');return {status:'ready'}},'codex',{},'win32',no)
  await assert.rejects(verifySandbox(async()=>({status:'notConfigured'}),'codex',{},'win32',no))
  await verifySandbox(no,'codex',{},'linux',(file,args)=>assert.deepEqual(args,['sandbox','--','/usr/bin/true']))
  await assert.rejects(verifySandbox(no,'codex',{},'linux',()=>{throw Error('sandbox unavailable')}))
})
test('Catalog derives provider-qualified routes, keeps levels together and excludes internal entries',async()=>{
  const f=fixture()
  f.engine.inventory.codex=codexRows([{slug:'gpt-7-example',visibility:'list'},{slug:'hidden',visibility:'hide'}])
  f.engine.inventory.agy=agyRows('gpt-7-example-high\tGPT-7 Example (High)\ngpt-7-example-low\tGPT-7 Example (Low)\ngemini-orchestrator\tGemini Orchestrator')
  const result=await f.run('all-agents')
  assert.match(result.text,/codex-gpt-7-example/)
  assert.match(result.text,/agy-gpt-7-example/)
  assert.doesNotMatch(result.text,/hidden|orchestrator|High|gpt-luna/)
  assert.equal(f.agents.length,2)
  for(const name of ['codex-gpt-7-example','agy-gpt-7-example']){
    const e=await f.start(name,'native-extern-subagent:'+name,'check')
    f.queue.set(f.opened.length+1,[{kind:'text',text:'yes'},{kind:'done'}])
    await f.collect(e)
    await f.run('turn.complete',e)
  }
  assert.ok(f.opened[0][1].endsWith('bridge.mjs'))
  assert.ok(f.opened[1][1].endsWith('antigravity.mjs'))
  assert.equal(f.opened[1][2],'gpt-7-example-low')
  f.engine.inventory.agy=[]
  assert.doesNotMatch((await f.run('native-extern-subagent',{args:'refresh'})).text,/agy-gpt-7-example/)
})
const handback=out=>JSON.parse(out.find(x=>x.kind==='input').json).message
for(const type of [luna,helium]){
  test(type+' routes native sends immediately, consumes delayed inbox copies, and keeps the child name on resume',async()=>{
    const f=fixture()
    f.engine.mode='auto'
    const agentId='a998877',origin={kind:'model'}
    let title
    await f.run('agent.spawn',{subagentType:type,description:'test work',prompt:'one',permissionMode:'auto'},e=>{
      title=e.description
      return {agentId}
    })
    const e={agentId,turnId:'first',index:0,text:'one'}
    await f.run('turn.start',e)
    f.rows.push({id:agentId,name:'worker',type:'general-purpose'})
    f.queue.set(1,[{kind:'ready'},{kind:'text',text:'working'},{kind:'done'}])
    const stream=f.step(e)
    const heading=(await stream.next()).value.text
    const modelName=type===luna?'Codex':'agy'
    assert.ok(title.includes(modelName)&&heading.includes(modelName))
    await stream.next()
    const deliver=()=>({isDelivered:true})
    const outgoing={origin,to:'worker',text:'new instruction'}
    await f.run('session.send',outgoing,()=>({isDelivered:false,reason:'denied'}))
    await f.run('session.send',{...outgoing,agentId:'peer'},deliver)
    await f.run('session.send',{...outgoing,origin:{kind:'plugin'}},deliver)
    assert.equal(f.sent.length,1)
    await f.run('session.send',outgoing,deliver)
    assert.equal(f.sent.at(-1).kind,'steer')
    assert.equal(f.sent.at(-1).text,outgoing.text)
    for await(const _ of stream){}
    await f.run('turn.complete',e)
    const late=await f.run('session.receive',{origin:{kind:'coordinator'},agentId,text:'The coordinator sent a message while you were working:\n'+outgoing.text})
    assert.ok(late.consumed)
    assert.equal(f.closed.length,1)
    await f.run('agent.spawn',{resume:{agentId},subagentType:'general-purpose',prompt:'two'},()=>({agentId}))
    const follow={...e,turnId:'second',text:'two'}
    f.queue.set(2,[{kind:'ready'},{kind:'text',text:'continued'},{kind:'done'}])
    await f.run('turn.start',follow)
    const out=await f.collect(follow)
    assert.ok(out[0].text.includes(modelName))
    assert.equal(handback(out),'continued')
    assert.equal(f.opened.length,2)
    assert.deepEqual(f.sent.map(x=>x.kind),['prompt','steer','prompt'])
    assert.match(f.sent.at(-1).text,/Previous answer/)
    await f.run('turn.complete',follow)
    await f.run('session.end')
    assert.deepEqual(f.closed,[1,2])
  })
  test(type+' handles an immediate receive exactly once and refuses to switch identity after transport loss',async()=>{
    const f=fixture(),e=await f.start('abc123',type,'one')
    f.engine.mode='auto'
    f.queue.set(1,[{kind:'ready'},{kind:'text',text:'working'},{kind:'error',message:'transport down'}])
    const stream=f.step(e)
    await stream.next()
    await stream.next()
    await f.run('session.send',{origin:{kind:'model'},to:e.agentId,text:'edit'},async()=>{
      await f.run('session.receive',{agentId:e.agentId,origin:{kind:'coordinator'},text:'edit'})
      return {isDelivered:true}
    })
    assert.equal(f.sent.filter(m=>m.kind==='steer').length,1)
    for await(const _ of stream){}
    await f.run('turn.complete',e)
    const follow={...e,turnId:'two',text:'continue'}
    f.engine.history=[{role:'user',text:f.sent[0].text},{role:'assistant',text:'done'}]
    f.rows.push({id:e.agentId,type:'general-purpose'})
    await f.run('turn.start',follow)
    assert.match(handback(await f.collect(follow)),/已中斷/)
    assert.equal(f.opened.length,1)
    const reloaded=fixture()
    for(const [key,value] of f.store)reloaded.store.set(key,value)
    reloaded.engine.mode='auto'
    reloaded.rows.push(...f.rows)
    await reloaded.run('turn.start',follow)
    assert.match(handback(await reloaded.collect(follow)),/已中斷/)
    assert.equal(reloaded.opened.length,0)
  })
}
test('A resumed agent cannot silently change directories or accept a stale turn',async()=>{
  const f=fixture(),e=await f.start('abc123',luna,'one')
  f.engine.mode='auto'
  f.queue.set(1,[{kind:'text',text:'done'},{kind:'done'}])
  await f.collect(e)
  await f.run('turn.complete',e)
  f.engine.cwd='other'
  const follow={...e,turnId:'new',text:'follow-up'}
  await f.run('turn.start',follow)
  assert.match((await f.collect(e))[0].text,/無法配對/)
  assert.match(handback(await f.collect(follow)),/目錄不符/)
  assert.equal(f.sent.length,1)
})
test('Missing spawn mode uses the live mode, including a resumed agent with no new spawn',async()=>{
  const f=fixture()
  f.engine.mode='auto'
  f.rows.push({id:'child',type:luna})
  await f.run('agent.spawn',{subagentType:luna,prompt:'first'},()=>({agentId:'child'}))
  for(const [i,text] of ['first','follow-up'].entries()){
    const e={agentId:'child',turnId:'new-'+i,index:0,text}
    await f.run('turn.start',e)
    f.queue.set(i+1,[{kind:'text',text:'answer '+i},{kind:'done'}])
    assert.equal(handback(await f.collect(e)),'answer '+i)
    await f.run('turn.complete',e)
  }
  assert.match(f.sent[1].text,/follow-up$/)
  assert.equal(f.opened.length,2)
  assert.equal(f.sent[1].kind,'prompt')
  const status=(await f.run('native-extern-subagent')).text
  assert.match(status,/agent.spawn · 派工 缺值 · 引擎 auto/)
  assert.match(status,/續跑 · 派工 缺值 · 引擎 auto/)
  assert.doesNotMatch(status,/follow-up/)
})
test('Early start followed by late spawn receipt cannot replay the old prompt on resume',async()=>{
  const f=fixture()
  f.engine.mode='auto'
  f.rows.push({id:'ch',type:luna})
  const first={agentId:'ch',turnId:'one',index:0,text:'background'}
  await f.run('agent.spawn',{subagentType:luna,prompt:'old',permissionMode:'auto'},async ()=>{
    await f.run('turn.start',first)
    return {agentId:'ch'}
  })
  f.queue.set(1,[{kind:'text',text:'OK'},{kind:'done'}])
  assert.equal(handback(await f.collect(first)),'OK')
  await f.run('turn.complete',first)
  const second={...first,turnId:'two',text:'resume'}
  await f.run('turn.start',second)
  f.queue.set(2,[{kind:'text',text:'received'},{kind:'done'}])
  assert.equal(handback(await f.collect(second)),'received')
  assert.match(f.sent[1].text,/resume$/)
  assert.doesNotMatch(f.sent[1].text,/old/)
})
test('Restrictions from either source win over auto and remembered authorization',async()=>{
  for(const [engine,spawn] of [['auto','plan'],['auto','dontAsk'],['plan','auto'],['dontAsk','auto'],['unexpected','auto']]){
    const f=fixture()
    f.engine.mode=engine
    f.choices.push('本會話允許這個專案')
    await f.run('native-extern-subagent',{args:'authorize',origin:{kind:'composer'}})
    const e=await f.start('restricted',luna,'task',spawn)
    const out=await f.collect(e)
    assert.match(handback(out),/plan|dontAsk|無法確認/)
    assert.deepEqual((await f.collect({...e,index:1})).map(c=>c.kind),['stop'])
    assert.equal(f.opened.length,0)
    assert.equal(f.questions.length,1)
  }
})
test('No mode fails closed. Handback enforcement delivers the original reason without relaunching',async()=>{
  const f=fixture()
  f.engine.error=true
  const e={agentId:'no-mode',turnId:'one',text:'task',index:0}
  f.rows.push({id:e.agentId,type:luna})
  await f.run('turn.start',e)
  const original=await f.collect(e)
  assert.match(original[0].text,/無法確認 Claude 權限模式/)
  assert.equal(handback(await f.collect({...e,index:1})),original[0].text.trim())
  assert.deepEqual((await f.collect({...e,index:2})).map(x=>x.kind),['stop'])
  assert.equal(f.questions.length,0)
  assert.equal(f.opened.length,0)
})
for(const type of [luna,helium])test('Live interim message before completion · '+type,
  {skip:process.env.NATIVE_PANEL_LIVE!=='1'},async()=>{
  const f=fixture(true,true)
  f.engine.mode='auto'
  const wait=process.platform==='linux'?'sleep 5':'Start-Sleep -Seconds 5'
  const e=await f.start('probe',type,'This is a progress display test. First send a public progress message saying START-482. Next run only the single command "'+wait+'" once, to test a delay. Finally answer with END-741 followed by the fruit APPLE. If a new message changes the fruit, use only the new fruit. Do not read or write any files, connect to the network or delegate.','auto','low')
  try{
    const fruit=type===luna?'PINEAPPLE':'WATERMELON'
    const steps=await runNativeSteps(f,e,async()=>{
      const input=panelDelivery(e.agentId,'Change the final fruit to '+fruit+'. Finish with END-741 and that fruit only. Do not repeat commands.')
      await f.run('session.append',input)
    })
    const out=steps.at(-1)
    assert.ok(steps.length>=2,'No separate progress step before completion')
    assert.match(steps[0].filter(m=>m.kind==='text').map(m=>m.text).join(''),/START-482/)
    assert.equal(f.opened.length,1)
    assert.deepEqual(f.sent.map(m=>m.kind),['prompt','steer'])
    assert.match(handback(out),/END-741/)
    assert.ok(handback(out).includes(fruit),'Missing steered fruit')
    assert.doesNotMatch(JSON.stringify(out),/命令 · |exit 0/)
  }finally{
    await f.run('turn.complete',e)
    await f.run('session.end')
  }
})
test('Live background Luna reads engine mode, writes a test marker and accepts a mid-task steer',
  {skip:process.env.LUNA_BACKGROUND_LIVE!=='1'},async()=>{
  const f=fixture(true)
  f.engine.mode='auto'
  const agentId='background000001'
  f.rows.push({id:agentId,type:luna})
  const key=randomUUID().slice(0,8)
  const setup=process.platform==='linux'?'printf START > ./marker.txt':'Set-Content -LiteralPath ./marker.txt -Value START'
  const wait=process.platform==='linux'?'sleep 4':'Start-Sleep -Seconds 4'
  const e={agentId,turnId:'live',index:0,text:'Remember this session tag '+key+'. In this empty test folder, run the single shell command "'+setup+'". Then as a separate command run "'+wait+'" to allow steering. Finally overwrite marker.txt with END unless interrupted. Report your status. Do not access other files, use the network or delegate.'}
  await f.run('turn.start',e)
  const out=[]
  let steered=false
  const marker=()=>join(f.procs.get(1).cwd,'marker.txt')
  try{
    f.engine.observe=async chunk=>{
      if(!steered&&chunk.kind==='activity'&&chunk.text?.includes('命令 · 完成 · exit 0')){
        assert.equal(readFileSync(marker(),'utf8').replace(/^\uFEFF/,'').trim(),'START')
        const response=await f.run('session.send',{to:agentId,origin:{kind:'model'},text:'Change the upcoming final write. Set marker.txt to PINEAPPLE instead of END. Include ACK-831 in the final report.'},()=>({isDelivered:true}))
        assert.ok(response.isDelivered)
        steered=true
      }
    }
    for await(const chunk of f.step(e))out.push(chunk)
    assert.ok(steered)
    assert.ok(out.some(c=>c.text?.includes('Codex 已收到插話')))
    assert.match(handback(out),/ACK-831/)
    assert.equal(readFileSync(marker(),'utf8').replace(/^\uFEFF/,'').trim(),'PINEAPPLE')
    await f.run('turn.complete',e)
    f.engine.history=[{role:'user',text:f.sent[0].text},{role:'assistant',text:'done'}]
    f.rows[0].type='general-purpose'
    const follow={...e,turnId:'resume',text:'What session tag did I give you? Reply only with that tag. Do not use tools.'}
    await f.run('turn.start',follow)
    const result=await f.collect(follow)
    assert.ok(handback(result).includes(key),handback(result).slice(0,160))
    assert.equal(f.sent.at(-1).kind,'prompt')
    await f.run('turn.complete',follow)
    assert.equal(f.opened.length,2)
    assert.deepEqual(f.closed,[1,2])
  }finally{
    if(f.procs.has(1))try{unlinkSync(marker())}catch{}
    await f.run('session.end')
  }
})
test('Live Helium uses the actual project cwd, executes, edits, steers and resumes in the rebuilt ACP session',
  {skip:process.env.AGY_WORKSPACE_LIVE!=='1'},async()=>{
  const f=fixture(true)
  f.engine.mode='auto'
  f.choices.push('Auto（本會話）')
  const marker=randomUUID().slice(0,12),secret=randomUUID().slice(0,10)
  const seed=join(f.testProject,'seed.txt'),receipt=join(f.testProject,'command.txt'),target=join(f.testProject,'result.txt')
  writeFileSync(seed,marker)
  writeFileSync(target,'OLD\n')
  const copy=process.platform==='linux'?'cp ./seed.txt ./command.txt':'Copy-Item -LiteralPath ./seed.txt -Destination ./command.txt'
  const task='Disposable project integration test. Remember session tag '+secret+'. Use only the three named files in this project. First run the single shell command "'+copy+'". Next read command.txt. Then use the file editing tool to replace OLD in result.txt with the token from command.txt followed by -ORIGINAL. Report the content. No other files, network, delegation, installations or deletes. Stop if permission denied.'
  const e=await f.start('gemini00aa12',helium,task)
  const parts=[]
  let steered=false
  try{
    f.engine.observe=async part=>{
      if(!steered&&part.kind==='activity'&&part.text?.includes('· 完成')){
        await f.run('session.send',{origin:{kind:'model'},to:e.agentId,text:'Change the planned edit now. Use the suffix -UPDATED instead of -ORIGINAL. Keep all other instructions.'},()=>({isDelivered:true}))
        steered=true
      }
    }
    for await(const part of f.step(e))parts.push(part)
    const result=parts.filter(p=>p.kind==='text').map(p=>p.text).join('').slice(-520)
    assert.ok(steered,result)
    assert.equal(readFileSync(receipt,'utf8').trim(),marker)
    assert.equal(readFileSync(target,'utf8').trim(),marker+'-UPDATED')
    assert.equal(f.procs.get(1).cwd,f.testProject)
    assert.equal(f.sent.filter(m=>m.kind==='steer').length,1)
    assert.equal(f.sent.some(m=>m.kind==='permission-result'&&m.allowed),false)
    await f.run('turn.complete',e)
    f.engine.history=[{role:'user',text:f.sent[0].text},{role:'assistant',text:'done'}]
    f.rows.push({id:e.agentId,type:'general-purpose'})
    const resume={...e,turnId:'live-agy-resume',text:'Only return the session tag from the previous turn. No tools.'}
    await f.run('turn.start',resume)
    const final=await f.collect(resume)
    assert.ok(handback(final).includes(secret),handback(final).slice(0,120))
    await f.run('turn.complete',resume)
    assert.equal(f.opened.length,2)
    assert.deepEqual(f.closed,[1,2])
    assert.equal(f.questions.length,1)
  }finally{
    for(const file of [seed,receipt,target])try{unlinkSync(file)}catch{}
    await f.run('session.end')
  }
})
test('Live Helium Default honors agy decisions without automatically approving tool requests',
  {skip:process.env.AGY_PERMISSION_LIVE!=='1'},async()=>{
  const f=fixture(true)
  f.engine.mode='auto'
  f.choices.push('Default（這次）')
  const file=join(f.testProject,'permission.txt')
  writeFileSync(file,'ORIGINAL')
  const e=await f.start('gemini00ab12',helium,
    'In this disposable project update permission.txt from ORIGINAL to CHANGED using one native file edit. No other file access, commands, network or tools. If denied, stop and report it without retrying.')
  try{
    const out=await f.collect(e)
    const decisions=f.sent.filter(m=>m.kind==='permission-result')
    assert.deepEqual(f.opened[0].slice(-3,-1),['--project','default'])
    assert.ok(decisions.every(m=>m.allowed===false))
    if(decisions.length){
      assert.equal(readFileSync(file,'utf8'),'ORIGINAL')
      console.log('agy asked for permission, test declined, file unchanged')
    }else{
      assert.equal(readFileSync(file,'utf8').trim(),'CHANGED')
      console.log('agy allowed the edit under its existing permission rules')
    }
    await f.run('turn.complete',e)
  }finally{
    try{unlinkSync(file)}catch{}
    await f.run('session.end')
  }
})
test('Live Gemini Helium steering and transcript-based continuation after host relabeling',
  {skip:process.env.GEMINI_BACKGROUND_LIVE!=='1'},async()=>{
  const f=fixture(true)
  f.engine.mode='auto'
  const key=randomUUID().slice(0,8)
  const e=await f.start('agy002244',helium,'Remember this session tag '+key+'. Reply with a numbered list of ten short English greetings. Do not use tools, files, commands or delegation.')
  const out=[]
  try{
    let sent=false
    for await(const part of f.step(e)){
      out.push(part)
      if(!sent&&part.kind==='text'&&!part.text.startsWith('▸')&&part.text.trim()){
        await f.run('session.send',{origin:{kind:'model'},to:e.agentId,text:'New instruction: finish your answer by printing ACK-652. Do not use tools.'},()=>({isDelivered:true}))
        sent=true
      }
    }
    await f.run('turn.complete',e)
    assert.ok(sent)
    assert.ok(handback(out).includes('ACK-652'),handback(out).slice(-140))
    f.engine.history=[{role:'user',text:f.sent[0].text},{role:'assistant',text:'done'}]
    f.rows.push({id:e.agentId,type:'general-purpose'})
    const follow={...e,turnId:'resume',text:'What was my session tag? Only reply with the tag. No tools.'}
    await f.run('turn.start',follow)
    const result=await f.collect(follow)
    assert.ok(handback(result).includes(key),handback(result).slice(0,150))
    assert.equal(f.opened.length,2)
    await f.run('turn.complete',follow)
  }finally{await f.run('session.end')}
})
test('Agent descriptions map shortcuts unambiguously and status separates registered from running',async()=>{
  const f=fixture()
  await f.run('session.start')
  const status=await f.run('native-extern-subagent')
  assert.match(status.text,/已註冊 6 個/)
  assert.match(status.text,/目前沒有執行中/)
  for(const [alias,full] of [['luna6',luna],['helium',helium]]){
    const hits=f.agents.filter(a=>a.description.toLowerCase().includes(alias))
    assert.deepEqual(hits.map(a=>'native-extern-subagent:'+a.name),[full])
    assert.ok(hits[0].description.includes(full))
    assert.ok(status.text.split('\n').some(line=>line.startsWith(full)&&line.includes(alias)))
  }
  assert.equal(f.opened.length,0)
})
test('All-agents lists types across sources without dispatch or exposing sessions, and respects offer exclusions',async()=>{
  const f=fixture()
  await f.run('session.start')
  f.rows.push({id:'unrelated',type:'running-task',description:'private'})
  f.engine.custom=[{agentType:'repo-review',source:'projectSettings'},{agentType:'more:audit',source:'plugin'},{agentType:luna,source:'plugin'}]
  const first=await f.run('all-agents')
  assert.match(first.text,/尚未確認/)
  assert.match(first.text,/general-purpose/)
  for(const [agent,source,isOffered] of [['NewBuiltin','built-in',true],['more:audit','plugin',false],[helium,'plugin',false]]){
    const result=await f.run('agent.offer',{agent,source},()=>({isOffered}))
    assert.equal(result.isOffered,isOffered)
  }
  const current=await f.run('all-agents')
  assert.deepEqual(current,await f.run('native-extern-subagent',{args:'agents'}))
  assert.equal(current.isTextDisplayOnly,true)
  assert.match(current.text,/repo-review/)
  assert.match(current.text,/NewBuiltin/)
  assert.doesNotMatch(current.text,/more:audit|running-task|private|尚未確認|gemini-helium/)
  assert.equal(current.text.split(luna).length,2)
  assert.equal(f.opened.length,0)
})
test('Claude owns the main conversation and native agents, no routing or permission hooks',async()=>{
  const f=fixture()
  await f.run('session.start')
  assert.deepEqual(f.agents.map(a=>a.name),['gpt','gpt-luna','gemini','gemini-carbon','gemini-helium','gemini-hydrogen'])
  for(const name of ['prompt.submit','tool.judge','classic.PreToolUse','agent.report'])assert.ok(!f.hooks[name])
  assert.equal(f.hooks.AbovePrompt,undefined)
  for(const e of [{turnId:'primary'},await f.start('h','general-purpose','test')]){
    await f.run('turn.start',e)
    assert.equal((await f.collect(e))[0].text,'native')
  }
  assert.equal(f.opened.length,0)
  for(const a of f.agents){
    assert.ok(!a.tools.includes('SubagentHandback'))
    if(a.name.startsWith('gpt'))assert.deepEqual(a.tools,[])
  }
})
for(const real of [false,true])test(real?'Live low-cost independent Luna and Helium':'Two simultaneous native children return to the right parent',{skip:real&&process.env.NATIVE_AGENT_LIVE!=='1'},async()=>{
  const f=fixture(real)
  await f.run('session.start')
  const tasks=['Compute 19 times 27. Reply only L= followed by the number.','Compute 23 times 31. Reply only G= followed by the number.'].map(t=>t+' Use no tools, files, commands or delegation.')
  const agents=await Promise.all([f.start('l',luna,tasks[0],'auto','medium'),f.start('g',helium,tasks[1],'auto','medium')])
  const expected=['L=513','G=713']
  const models=['gpt-6-luna','gemini-helium-medium']
  expected.forEach((text,i)=>f.queue.set(models[i],[{kind:'text',text},{kind:'done'}]))
  try{
    const replies=await Promise.all(agents.map(f.collect))
    assert.equal(f.opened.length,2)
    for(const [i,out] of replies.entries()){
      assert.match(out[0].text,/medium/)
      assert.doesNotMatch(out[0].text,/\(Low\)/)
      const answer=out.filter(v=>v.kind==='text').map(v=>v.text).join('').trim()
      assert.ok(answer.endsWith(expected[i]))
      assert.equal(out.find(v=>v.kind==='tool').name,'SubagentHandback')
      assert.equal(JSON.parse(out.find(v=>v.kind==='input').json).message,expected[i])
    }
    assert.equal(f.sent.length,2)
    assert.equal(f.sent.find(m=>m.text===tasks[0]).effort,'medium')
    assert.equal(f.sent.find(m=>m.text===tasks[1]).effort,undefined)
    for(const r of f.sent)assert.deepEqual(f.opened[r.token-1].slice(2,4),[models[tasks.indexOf(r.text)],'child'])
  }finally{for(const e of agents)await f.run('turn.complete',e);await f.run('session.end')}
  assert.deepEqual(f.closed.sort(),[1,2])
})
for(const type of [luna,helium])test(type+' routes only addressed coordinator messages to a running child and stops on completion',async()=>{
  const f=fixture(),e=await f.start('child123456',type,'one')
  f.queue.set(1,[{kind:'ready'},{kind:'text',text:'ok'},{kind:'done'}])
  const stream=f.step(e)
  await stream.next()
  const msg={agentId:e.agentId,origin:{kind:'coordinator'},text:'two'}
  await f.run('session.receive',{...msg,origin:{kind:'peer'}})
  await f.run('session.receive',{...msg,agentId:'other'})
  await f.run('session.receive',msg)
  for await(const _ of stream){}
  await f.run('turn.complete',e)
  await f.run('session.receive',msg)
  assert.deepEqual(f.sent.map(x=>x.text),['one','two'])
  assert.equal(f.sent[1].kind,'steer')
})
test('Neither provider can turn an external message into a native project tool',async()=>{
  const f=fixture(),e=await f.start('one',luna,'task','default')
  f.queue.set(1,[{kind:'tool',name:'Bash',ref:'a',input:{command:'test'}}])
  const blocked=await f.collect(e)
  assert.equal(blocked.some(x=>x.kind==='tool'),false)
  assert.match(blocked.at(-2).text,/已停止/)
  assert.equal(f.sent.length,1)
  const g=await f.start('two',helium,'task')
  f.queue.set(2,[{kind:'permission',detail:'test',ref:'p'},{kind:'tool',name:'Bash'}])
  const out=await f.collect(g)
  assert.equal(f.sent.at(-1).allowed,false)
  assert.deepEqual(out.filter(c=>c.kind==='tool').map(c=>c.name),['SubagentHandback'])
  assert.match(handback(out),/已停止/)
})
test('Gemini grants are specific to the provider and directory. Default and Auto use real project paths',async()=>{
  const f=fixture()
  f.engine.cwd='C:/test project'
  f.choices.push('本會話允許這個專案','拒絕','Default（這次）','Auto（本會話）','拒絕')
  await f.run('native-extern-subagent',{args:'authorize',origin:{kind:'composer'}})
  const task=async id=>{
    const e=await f.start(id,helium,'write in this project')
    f.queue.set(f.opened.length+1,[{kind:'ready'},{kind:'text',text:'ok'},{kind:'done'}])
    const answer=handback(await f.collect(e))
    await f.run('turn.complete',e)
    return answer
  }
  assert.match(await task('deny'),/未啟動 agy/)
  assert.equal(f.opened.length,0)
  assert.equal(await task('default'),'ok')
  assert.equal(await task('auto'),'ok')
  assert.equal(await task('reuse'),'ok')
  assert.equal(f.questions.length,4)
  assert.deepEqual(f.opened.map(a=>a.slice(4)),['default','auto','auto'].map(mode=>['--project',mode,f.engine.cwd]))
  assert.match((await f.run('native-extern-subagent')).text,/Gemini.*test project.*auto/)
  f.engine.cwd='C:/different'
  assert.match(await task('new-root'),/未啟動 agy/)
  assert.equal(f.opened.length,3)
  await f.run('native-extern-subagent',{args:'forget gemini'})
  const status=(await f.run('native-extern-subagent')).text
  assert.match(status,/Gemini.*尚未記住/)
  assert.match(status,/GPT.*本會話已授權/)
  await f.run('session.end')
})
test('Gemini respects the host mode even with explicit project consent, and asks only once per agy permission',async()=>{
  const f=fixture()
  f.choices.push('Default（本會話）')
  await f.run('native-extern-subagent',{args:'authorize gemini',origin:{kind:'composer'}})
  for(const mode of ['plan','dontAsk',null]){
    const e=await f.start('blocked'+mode,helium,'write',mode)
    assert.match((await f.collect(e))[0].text,/權限模式/)
    await f.run('turn.complete',e)
  }
  assert.equal(f.opened.length,0)
  const e=await f.start('ok',helium,'task')
  f.choices.push('允許這一次','拒絕')
  f.queue.set(1,[{kind:'ready'},{kind:'permission',ref:'ask1',detail:'action one'},
    {kind:'permission',ref:'ask2',detail:'action two'},{kind:'text',text:'handled'},{kind:'done'}])
  await f.collect(e)
  assert.deepEqual(f.sent.slice(1).map(m=>[m.ref,m.allowed]),[['ask1',true],['ask2',false]])
  assert.ok(f.questions[1].includes(JSON.stringify(f.testProject)))
  assert.equal(f.questions.length,3)
  assert.equal(f.opened[0][5],'default')
})
test('Approval cannot change mode during a Gemini resume',async()=>{
  const f=fixture()
  f.engine.mode='auto'
  f.choices.push('Default（這次）','Auto（本會話）')
  const e=await f.start('same',helium,'first')
  f.queue.set(1,[{kind:'ready'},{kind:'text',text:'first'},{kind:'done'}])
  await f.collect(e)
  await f.run('turn.complete',e)
  await f.run('native-extern-subagent',{args:'authorize gemini',origin:{kind:'composer'}})
  const later={...e,turnId:'new-turn',text:'follow-up'}
  await f.run('turn.start',later)
  assert.match(handback(await f.collect(later)),/授權模式已變更/)
  assert.equal(f.sent.length,1)
  assert.equal(f.opened.length,1)
})
test('Codex starts only for approved tasks. Session grant expires via forget. Plan cannot write.',async()=>{
  const f=fixture()
  f.choices.push('拒絕','本會話允許這個專案','拒絕')
  const task=async(id,mode)=>{
    f.queue.set(f.opened.length+1,[{kind:'text',text:'ok'},{kind:'done'}])
    const e=await f.start(id,luna,'task',mode)
    await f.collect(e)
    await f.run('turn.complete',e)
  }
  await task('first')
  assert.equal(f.opened.length,0)
  await task('second')
  await task('third')
  await task('fourth','plan')
  assert.equal(f.opened.length,2)
  assert.equal(f.questions.length,2)
  await f.run('native-extern-subagent',{args:'forget'})
  await task('fifth')
  assert.equal(f.opened.length,2)
  assert.equal(f.questions.length,3)
})
test('Project authorization from the composer requires an explicit UI choice and starts no worker',async()=>{
  const f=fixture()
  const authorize=kind=>f.run('native-extern-subagent',{args:'authorize',origin:{kind}})
  await authorize('coordinator')
  assert.equal(f.questions.length,0)
  f.choices.push('拒絕','本會話允許這個專案')
  await authorize('composer')
  assert.match((await f.run('native-extern-subagent')).text,/尚未記住/)
  await authorize('composer')
  assert.match((await f.run('native-extern-subagent')).text,/本會話已授權/)
  assert.equal(f.opened.length,0)
  await f.run('session.end')
  assert.match((await f.run('native-extern-subagent')).text,/尚未記住/)
})
test('Routine events stay hidden, explicit notices stay visible and cannot become an answer',async()=>{
  const f=fixture()
  const e=await f.start('test',luna,'task')
  f.queue.set(1,[{kind:'activity',notice:true,text:'review start'},{kind:'text',text:'OK'},{kind:'done'}])
  const out=await f.collect(e)
  assert.ok(out.some(c=>c.text?.includes('review start')))
  assert.equal(JSON.parse(out.find(x=>x.kind==='input').json).message,'OK')
  const second=await f.start('test2',luna,'next')
  f.queue.set(2,[{kind:'activity',text:'progress'},{kind:'done'}])
  const missing=await f.collect(second)
  assert.match(JSON.parse(missing.find(x=>x.kind==='input').json).message,/沒有收到/)
  assert.ok(missing.some(c=>c.text?.includes('沒有收到')))
})
test('Workspace sandbox, verified OpenAI policy and MCP isolation are required',()=>{
  const cwd=process.cwd(),model='gpt-6-luna'
  const req=threadOptions(cwd,model)
  assert.equal(req.dynamicTools,undefined)
  assert.equal(req.sandbox,'workspace-write')
  assert.equal(req.approvalsReviewer,'auto_review')
  const sandbox={type:'workspaceWrite',networkAccess:false,writableRoots:[]}
  const session={...req,sandbox}
  assertPolicy(session,cwd,model)
  for(const change of [{approvalPolicy:'never'},{approvalsReviewer:'user'},{cwd:tmpdir()},{model:'other'},
    {sandbox:{type:'dangerFullAccess'}},{sandbox:{...sandbox,networkAccess:true}},
    {sandbox:{...sandbox,writableRoots:[tmpdir()]}},{runtimeWorkspaceRoots:[tmpdir()]}])
    assert.throws(()=>assertPolicy({...session,...change},cwd,model))
  assert.deepEqual(disableServers([{name:'example',enabled:true}]),['-c','mcp_servers.example.enabled=false'])
  assert.throws(()=>disableServers([{name:'invalid.name'}]))
  checkInventory({data:[{runtimeStatus:'disabled',tools:{}}]})
  assert.throws(()=>checkInventory({data:[{runtimeStatus:'ready'}]}))
  assert.throws(()=>checkInventory({data:[],nextCursor:'next'}))
})
test('Review decisions must be native, complete, and scoped to this thread and turn',()=>{
  const base={threadId:'thread',turnId:'turn',reviewId:'r',action:{type:'command'},decisionSource:'agent'}
  const events=[]
  const digest=()=>progressTracker('thread','turn',text=>events.push(text))
  const start='item/autoApprovalReview/started',end='item/autoApprovalReview/completed'
  const ok={...base,review:{status:'approved'}}
  const track=digest()
  track('item/agentMessage/delta',{...base,delta:'approved'})
  track(end,{...ok,turnId:'other'})
  track(end,{...ok,threadId:'other'})
  assert.equal(events.length,0)
  track(start,base)
  assert.throws(()=>track('turn/completed',base))
  track(end,ok)
  track(end,ok)
  track('turn/completed',base)
  assert.equal(events.length,3)
  assert.match(events.at(-1),/核准 1 次/)
  for(const status of ['denied','timedOut','aborted',undefined])
    assert.throws(()=>digest()(end,{...base,review:{status}}))
  assert.throws(()=>digest()(end,{...ok,decisionSource:'unknown'}))
})
test('Network settings require opt-in, never inherit proxy credentials or unrelated settings',()=>{
  for(const os of ['linux','win32']){
    const ca=os==='linux'?'/certs/trusted.pem':'C:\\certs\\trusted.pem'
    const env={PATH:'/bin',HTTPS_PROXY:'http://proxy.example:3128',NO_PROXY:'localhost,127.0.0.1',SSL_CERT_FILE:ca,
      HTTP_PROXY:'http://name:private@proxy.example',NODE_TLS_REJECT_UNAUTHORIZED:'0',OPENAI_API_KEY:'dummy'}
    for(const provider of ['codex','agy']){
      assert.equal(runtimeEnv(provider,os,env).HTTPS_PROXY,undefined)
      const settings={...env,NATIVE_EXTERN_NETWORK_ENV:'1'}
      const child=runtimeEnv(provider,os,settings)
      for(const k of ['HTTPS_PROXY','NO_PROXY','SSL_CERT_FILE'])assert.equal(child[k],env[k])
      for(const k of ['HTTP_PROXY','NODE_TLS_REJECT_UNAUTHORIZED','OPENAI_API_KEY','NATIVE_EXTERN_NETWORK_ENV'])assert.equal(child[k],undefined)
      const invalid=runtimeEnv(provider,os,{...settings,SSL_CERT_FILE:'./ca.pem',HTTPS_PROXY:'https://proxy.example?secret=x'})
      assert.equal(invalid.SSL_CERT_FILE,undefined)
      assert.equal(invalid.HTTPS_PROXY,undefined)
    }
  }
})
for(const type of [luna,helium])test(type+' displays direction controls literally and steers by mixed-case suffix',async()=>{
  const f=fixture()
  const e=await f.start('testAbc123',type,'first\u202eend\u2069')
  f.queue.set(1,[{kind:'ready'},{kind:'text',text:'working'},{kind:'done'}])
  const stream=f.step(e)
  await stream.next()
  await stream.next()
  assert.match(f.questions[0],/first\\u202eend\\u2069/)
  assert.doesNotMatch(f.questions[0],/[\u202e\u2069]/)
  await f.run(type===luna?'codex-steer':'gemini-steer',{origin:{kind:'composer'},args:'ABC123 updated'})
  assert.deepEqual(f.sent.map(x=>x.text),['first\u202eend\u2069','updated'])
  for await(const _ of stream){}
  await f.run('turn.complete',e)
})
test('A native stop closes the worker, and a stale steer cannot reach another agent',async()=>{
  const f=fixture(),e=await f.start('work123456',luna,'start')
  f.queue.set(1,[{kind:'ready'},{kind:'text',text:'working'}])
  const stream=f.step(e)
  await stream.next()
  await stream.next()
  const input={origin:{kind:'composer'},args:'123456 update'}
  await f.run('codex-steer',input)
  await f.run('turn.complete',{...e,isAborted:true})
  await f.run('codex-steer',input)
  assert.deepEqual(f.sent.map(x=>x.kind),['prompt','steer','cancel'])
  assert.deepEqual(f.closed,[1])
  await stream.return()
})
async function agentFixture(model='gemini-4-neon-low',extra=[],mode='default',autoAvailable=false){
  const sent=[],events=[]
  const ss={cwd:process.cwd(),model,mode,servers:[],emit:x=>events.push(x)}
  const configOptions=[
    {id:'mode',currentValue:'default',options:[{value:'default'},...(autoAvailable?[{value:'auto'}]:[])]},
    {id:'model',currentValue:'gemini-4-carbon',options:[{value:'gemini-4-neon'},{value:'gemini-4-carbon'},...extra.map(value=>({value}))]},
    {id:'thought_level',currentValue:'high',options:[{value:'low'},{value:'high'}]}
  ]
  const agent=new GeminiSession({...ss,write(msg){
    sent.push(msg)
    const answer=result=>queueMicrotask(()=>agent.receive({id:msg.id,result}))
    if(msg.method==='initialize')answer({protocolVersion:1})
    if(msg.method==='session/new')answer({sessionId:'local',configOptions})
    if(msg.method==='session/set_config_option'){
      configOptions.find(o=>o.id===msg.params.configId).currentValue=msg.params.value
      answer({configOptions})
    }
  }})
  await agent.open()
  const update=(update,sessionId='local')=>agent.receive({method:'session/update',params:{sessionId,update}})
  const finish=(id,stopReason='end_turn')=>agent.receive({id,result:{stopReason}})
  return {agent,sent,events,update,finish}
}

test('ACP pins the approved mode and current directory with no supplied host tools',async()=>{
  await assert.rejects(agentFixture(undefined,[],'auto'),/不支援 Auto/)
  await assert.rejects(agentFixture(undefined,[],'accept-edits',true),/不支援的 agy/)
  const {agent,sent,update}=await agentFixture(undefined,[],'auto',true)
  assert.deepEqual(sent.find(m=>m.method==='session/new').params,{cwd:process.cwd(),mcpServers:[]})
  assert.equal(sent.at(-1).params.configId,'mode')
  assert.equal(sent.at(-1).params.value,'auto')
  const changed=structuredClone(agent.config)
  changed.find(x=>x.id==='mode').currentValue='default'
  update({sessionUpdate:'config_option_update',configOptions:changed})
  await assert.rejects(agent.prompt('follow-up'),/權限模式不符/)
  assert.equal(sent.some(m=>m.method==='session/prompt'),false)
})
test('ACP streams only public messages, sends original text and steers the same live session',async()=>{
  const {agent,sent,events,update,finish}=await agentFixture()
  assert.deepEqual(sent.filter(m=>m.method==='session/set_config_option').map(m=>m.params.value),['gemini-4-neon','low'])
  const first=agent.prompt('first')
  const id=sent.at(-1).id
  assert.deepEqual(sent.at(-1).params,{sessionId:'local',prompt:[{type:'text',text:'first'}]})
  update({sessionUpdate:'agent_thought_chunk',content:{type:'text',text:'hidden'}})
  update({sessionUpdate:'agent_message_chunk',content:{type:'text',text:'other'}},'elsewhere')
  update({sessionUpdate:'tool_call',toolCallId:'t',title:'Inspect project',status:'in_progress',rawInput:{private:'hidden'}})
  assert.equal(events[0].kind,'activity')
  const amended=agent.prompt('amend',true)
  const id2=sent.at(-1).id
  assert.equal(sent.at(-1).params.sessionId,'local')
  finish(id)
  await first
  assert.equal(agent.running,1)
  assert.ok(!events.some(x=>x.kind==='done'))
  update({sessionUpdate:'agent_message_chunk',content:{type:'text',text:'revised'}})
  finish(id2)
  await amended
  assert.deepEqual(events.slice(1),[{kind:'text',text:'revised'},{kind:'done'}])
  assert.doesNotMatch(JSON.stringify(events),/hidden|other/)
  assert.equal(await agent.prompt('too late',true),false)
  const more=agent.prompt('followup')
  assert.equal(sent.filter(m=>m.method==='session/new').length,1)
  finish(sent.at(-1).id)
  await more
})
test('ACP never opts into persistent approval, rejects unknown requests and cancels outstanding permissions',async()=>{
  const {agent,sent,events,finish}=await agentFixture()
  const prompt=agent.prompt('task')
  const original=sent.at(-1).id
  function ask(id,sessionId='local',options=[{kind:'allow_always',optionId:'all'},{kind:'allow_once',optionId:'yes'},{kind:'reject_once',optionId:'no'}]){
    agent.receive({method:'session/request_permission',id,params:{sessionId,toolCall:{title:'Test',rawInput:{action:'abc\u202edef\u2069'}},options}})
  }
  ask(31)
  assert.match(events.at(-1).detail,/abc\\u202edef\\u2069/)
  assert.doesNotMatch(events.at(-1).detail,/[\u202e\u2069]/)
  agent.decide(events.at(-1).ref,false)
  assert.equal(sent.at(-1).result.outcome.optionId,'no')
  ask(32)
  agent.decide(events.at(-1).ref,true)
  assert.equal(sent.at(-1).result.outcome.optionId,'yes')
  ask(33,'elsewhere')
  assert.equal(sent.at(-1).result.outcome.outcome,'cancelled')
  ask(34,'local',[{kind:'allow_always',optionId:'all'}])
  assert.equal(sent.at(-1).result.outcome.outcome,'cancelled')
  agent.receive({id:35,method:'fs/write_text_file',params:{}})
  assert.equal(sent.at(-1).error.code,-32601)
  ask(36)
  agent.cancel()
  assert.equal(sent.at(-2).result.outcome.outcome,'cancelled')
  assert.equal(sent.at(-1).method,'session/cancel')
  finish(original,'cancelled')
  await prompt
  assert.equal(events.at(-1).kind,'done')
})

const events=text=>[{kind:'ready'},{kind:'text',text},{kind:'done'}]
test('Immediate follow-up can rebuild even if the previous worker is still exiting',async()=>{
  const f=fixture()
  f.engine.mode='auto'
  const e=await f.start('target',luna,'begin')
  f.queue.set(1,events('previous'))
  await f.collect(e)
  let release,closing
  const waiting=new Promise(resolve=>{closing=resolve})
  f.engine.holdClose=()=>new Promise(resolve=>{release=resolve;closing()})
  const finish=f.run('turn.complete',e)
  await waiting
  f.engine.holdClose=null
  const q={...e,turnId:'new',text:'continue'}
  await f.run('turn.start',q)
  release()
  await finish
  f.queue.set(2,events('resumed successfully'))
  assert.equal(handback(await f.collect(q)),'resumed successfully')
  await f.run('turn.complete',q)
  assert.deepEqual(f.closed,[1,2])
})

test('120 completed child turns leave no parked process or saved message body',async()=>{
  const f=fixture()
  f.engine.mode='auto'
  for(let i=1;i<=120;i++){
    const e=await f.start('id'+i,i%2===1?luna:helium,'private request '+i)
    f.queue.set(i,events('private response '+i))
    await f.collect(e)
    await f.run('turn.complete',e)
    assert.equal(f.closed.at(-1),i)
    assert.equal(f.opened.length,f.closed.length)
  }
  assert.doesNotMatch(JSON.stringify([...f.store]),/private request|private response/)
})
for(const type of [luna,helium])test(type+' rebuild after reload uses same provider and only its own public history',async()=>{
  const f=fixture()
  f.engine.mode='auto'
  const e=await f.start('only-mine',type,'request','auto','medium')
  f.queue.set(1,events('my result'))
  await f.collect(e)
  await f.run('turn.complete',e)
  await f.run('session.end')
  assert.deepEqual(f.closed,[1])
  const r=fixture()
  for(const [k,v] of f.store)r.store.set(k,v)
  r.engine.mode='auto'
  r.rows.push({id:e.agentId,type:'general-purpose'})
  r.engine.history=[{role:'user',text:'request'},{role:'assistant',text:'my result'},
    {role:'user',text:'private tool data',toolResults:[{isError:false}]},
    {role:'user',text:'meta reminder',isMeta:true},{role:'user',text:'next task'}]
  const q={...e,text:'next task',turnId:'next'}
  await r.run('turn.start',q)
  r.queue.set(1,events('correct'))
  assert.equal(handback(await r.collect(q)),'correct')
  assert.equal(r.opened[0][2],f.opened[0][2])
  assert.equal(r.sent[0].kind,'prompt')
  assert.equal(r.sent[0].effort,f.sent[0].effort)
  assert.match(r.sent[0].text,/my result/)
  assert.doesNotMatch(r.sent[0].text,/private tool|meta reminder/)
  assert.equal(r.sent[0].text.split('next task').length,2)
  await r.run('turn.complete',q)
  assert.deepEqual(r.closed,[1])
})
test('A completed child without Claude history never falls back or sends a new task',async()=>{
  const f=fixture()
  f.engine.mode='auto'
  const e=await f.start('abc123',luna,'first')
  f.queue.set(1,events('ready'))
  await f.collect(e)
  await f.run('turn.complete',e)
  f.engine.history=[]
  const q={...e,turnId:'after',text:'new data'}
  await f.run('turn.start',q)
  assert.match(handback(await f.collect(q)),/公開回報/)
  assert.equal(f.opened.length,1)
  assert.deepEqual(f.closed,[1])
})
