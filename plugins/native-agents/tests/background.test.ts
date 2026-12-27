import {test,expect} from 'claude-code/testing'

async function loadTestCatalog($,on){
  const specs=[]
  on('tool.register',(_,e)=>({value:{tool:'mcp__native-extern-subagent__'+e.name}}))
  on('store.get',()=>({value:undefined}))
  on('process.run',()=>({value:{exitCode:0,stderr:'',stdout:JSON.stringify({
    codex:[{name:'gpt-luna',id:'gpt-6-luna',label:'GPT-6 Luna',speeds:['priority'],efforts:['low','high']}],
    agy:[{name:'gemini-helium',id:'gemini-helium-low',label:'Gemini Helium (Low)',efforts:['low','high'],variants:{low:'gemini-helium-low',high:'gemini-helium-high'}}]
  })}}))
  on('command.register',(_,e)=>({value:{command:e.name}}))
  on('agent.register',(_,e)=>{
    specs.push(e)
    return {value:{agent:'native-extern-subagent:'+e.name}}
  })
  on('session.start',(_,e)=>({cwd:e.cwd}))
  await $.session.start({cwd:'/tmp/nes-test'})
  expect(specs.length).toBe(2)
  expect(specs[0].tools).toEqual(['mcp__native-extern-subagent__progress'])
  expect(specs[1].tools).toEqual(['mcp__native-extern-subagent__progress'])
}

test('Background launch without spawn metadata checks engine mode and returns authorization failure once',async ($,on)=>{
  const agentId='agent-background'
  const turnId='fresh'
  let asked=0
  on('agent.list',()=>({value:[{id:agentId,type:'native-extern-subagent:gpt-luna',status:'running',kind:'local_agent',description:'test',label:'test',taskStatus:'running'}]}))
  on('state.get',()=>({value:{value:'auto',version:1}}))
  on('session.cwd',()=>({value:'/tmp/nes-test'}))
  on('tool.call',{tool:'AskUserQuestion'},(_,e)=>{
    asked++
    return {result:{questions:e.questions,answers:{[e.questions[0].question]:'拒絕'}}}
  })
  on('turn.start',(_,e)=>({turnId:e.turnId}))
  await loadTestCatalog($,on)
  await $.turn.start({agentId,turnId,text:'test'})
  const out=[]
  for await(const part of $.turn.step({agentId,turnId,index:0,messageCount:1,model:'test'}))out.push(part)
  expect(out.filter(p=>p.kind==='tool').map(p=>p.name)).toEqual(['SubagentHandback'])
  expect(JSON.parse(out.find(p=>p.kind==='input').json).message).toMatch(/未取得 Codex 專案授權/)
  expect(asked).toBe(1)
})

test('Background task in plan mode is blocked before any project prompt',async ($,on)=>{
  const agentId='plan-background',turnId='plan-test'
  on('agent.list',()=>({value:[{id:agentId,type:'native-extern-subagent:gpt-luna',status:'running',kind:'local_agent',description:'test',label:'test',taskStatus:'running'}]}))
  on('state.get',()=>({value:{value:'plan',version:2}}))
  on('session.cwd',()=>({value:'/tmp/nes-test'}))
  on('turn.start',(_,e)=>({turnId:e.turnId}))
  await loadTestCatalog($,on)
  await $.turn.start({agentId,turnId,text:'test'})
  const out=[]
  for await(const part of $.turn.step({agentId,turnId,index:0,messageCount:1,model:'test'}))out.push(part)
  expect(out[0].text).toMatch(/權限模式 plan/)
})

for(const provider of ['codex','gemini'])test(provider+' native SendMessage steers before a queued receive and resumes the same child',async ($,on)=>{
  const agentId='a012345678'
  const gemini=provider==='gemini'
  on('session.messages',(_,e)=>({value:e.agentId===agentId?[{role:'user',text:'earlier task'},{role:'assistant',text:'prior report'}]:[]}))
  let opens=0,kind='native-extern-subagent:'+(gemini?'gemini-helium':'gpt-luna')
  const sent=[],parts=[],notices=[]
  on('session.append',(_,e,next)=>{if(e.door!=='delivery')notices.push(e);return next(e)})
  on('agent.list',()=>({value:[{id:agentId,type:kind,effort:opens?'low':'high',status:'running',kind:'local_agent',description:'test',label:'test',taskStatus:'running'}]}))
  on('state.get',()=>({value:{value:'auto',version:1}}))
  on('session.cwd',()=>({value:'/tmp/nes-test'}))
  on('tool.call',{tool:'AskUserQuestion'},(_,e)=>({result:{questions:e.questions,answers:{[e.questions[0].question]:gemini?'Auto（本會話）':'允許這一次'}}}))
  on('store.set',()=>({value:undefined}))
  on('turn.start',(_,e)=>({turnId:e.turnId}))
  on('turn.complete',(_,e)=>({text:e.answer}))
  on('session.send',()=>({isDelivered:true}))
  on('process.open',(_,e)=>{
    opens++
    if(gemini){
      expect(e.argv[2]).toBe('gemini-helium-high')
      expect(e.cwd.replaceAll('\\','/').endsWith('/tmp/nes-test')).toBe(true)
      expect(e.argv.slice(-3,-1)).toEqual(['--project','auto'])
      expect(e.argv.at(-1).replaceAll('\\','/').endsWith('/tmp/nes-test')).toBe(true)
    }
    return {value:{pid:1}}
  })
  on('process.send',(_,e)=>{sent.push(JSON.parse(e.text));return {value:undefined}})
  let reads=0
  on('process.read',()=>{
    const begin=reads++%2===0
    const boundary=gemini?{kind:'activity',boundary:true,text:'agy command'}:{kind:'messageEnd',phase:'commentary'}
    // Assert that delivery precedes even reading the final answer.
    if(!begin)expect(notices.length).toBe(0)
    const items=begin?[{kind:'ready'},{kind:'text',text:'checking '},{kind:'text',text:'the change'},boundary,
      {kind:'activity',text:'Codex command finished'}]:[{kind:'text',text:'hi'},{kind:'done'}]
    return {value:{stream:'stdout',text:items.map(m=>JSON.stringify(m)).join('\n')+'\n'}}
  })
  on('process.close',()=>({value:undefined}))
  on('session.end',()=>({sessionId:'test'}))
  await loadTestCatalog($,on)
  for(const turnId of ['initial','resumed']){
    await $.turn.start({agentId,turnId,text:turnId})
    const first=[]
    for await(const p of $.turn.step({agentId,turnId,index:0,messageCount:1,model:'test'}))first.push(p)
    const receipt=first.find(p=>p.kind==='tool')
    expect(first.filter(p=>p.kind==='text').map(p=>p.text).join('')).toMatch(/checking the change/)
    expect(receipt.name).toBe('mcp__native-extern-subagent__progress')
    expect(first.at(-1).stopReason).toBe('tool_use')
    expect(reads).toBe(turnId==='initial'?1:3)
    if(turnId==='initial'){
      const ack=await $.tool.call({tool:receipt.name,agentId,tool_use_id:receipt.id})
      expect(ack.result).toBe('已接收進度')
      await $.session.send({origin:{kind:'model'},to:agentId,text:'new detail'})
      expect(sent.map(m=>m.kind)).toEqual(['prompt','steer'])
    }else{
      // A human queued_command preempts this step's receipt.
      const text='<system-reminder>\nThe user sent a new message while you were working:\n\n<pasted_content id="fd4a">\nnew fruit\n</pasted_content id="fd4a">\n\nThis is how Claude Code surfaces messages the user sends mid-turn — within the running turn, often alongside the next tool result, rather than as a separate conversation turn. Address the message above as you continue this turn.\n</system-reminder>'
      await $.session.append({agentId,uuid:'delivery-1',door:'delivery',origin:{kind:'composer'},message:{type:'attachment',name:'queued_command',content:[{type:'text',text}]}})
      expect(sent.at(-1).text).toBe('new fruit')
    }
    for await(const p of $.turn.step({agentId,turnId,index:1,messageCount:3,model:'test'}))parts.push(p)
    expect(parts.some(part=>part.text?.includes('command'))).toBe(false)
    expect(JSON.parse(parts.filter(p=>p.kind==='input').at(-1).json).message).toBe('hi')
    await $.turn.complete({agentId,turnId,answer:'hi',isAborted:false,reason:'answer',durationMs:1})
    kind='general-purpose'
    if(turnId==='initial'){
      const result=await $.session.receive({origin:{kind:'coordinator'},agentId,text:'new detail'})
      expect(result.consumed).toBeDefined()
    }
  }
  expect(opens).toBe(2)
  expect(sent[2].text).toMatch(/prior report/)
  expect(notices.length).toBe(0)
  if(!gemini)expect(sent.map(m=>m.effort)).toEqual(['high',undefined,'high',undefined])
  expect(sent.map(m=>m.kind)).toEqual(['prompt','steer','prompt','steer'])
  expect(parts.filter(p=>p.kind==='tool').map(p=>p.name)).toEqual(['SubagentHandback','SubagentHandback'])
  await $.session.end({sessionId:'test'})
})
