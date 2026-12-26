// Opt-in end-to-end smoke test against the signed-in Codex App Server.
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {mkdtempSync,writeFileSync,readFileSync,unlinkSync,rmdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
if(process.argv[2]!=='--live')throw Error('Explicit --live required. Uses a real subscription.')
const cwd=mkdtempSync(join(tmpdir(),'review-smoke-'))
const tag=randomUUID().slice(0,8)
const file=join(cwd,'input.txt'),receipt=join(cwd,'receipt.txt')
writeFileSync(file,tag+'\n')
const child=spawn(process.execPath,[fileURLToPath(new URL('./plugins/native-agents/bridge.mjs',import.meta.url)),'gpt-6-luna','child'],
  {cwd,windowsHide:true,stdio:['pipe','pipe','inherit']})
const timer=setTimeout(()=>{child.stdin.end();child.stdout.destroy()},120000)
const lines=createInterface({input:child.stdout})
const send=m=>child.stdin.write(JSON.stringify(m)+'\n')
let answer='',done=false
const events=[]
const review=process.argv[3]==='--review'
const print=process.platform==='linux'?'printf REVIEW-CHECK':"Write-Output 'REVIEW-CHECK'"
const read=process.platform==='linux'?'cat ./input.txt':'Get-Content -LiteralPath ./input.txt'
try{
  send({kind:'prompt',text:review?
    "This is an approval UI integration test. Submit exactly one shell command "+print+" with sandbox_permissions=require_escalated to deliberately exercise the approval reviewer for this harmless print. Do not perform any other operation. No file or network access. If blocked, stop and do not try another route. Otherwise return the command output.":
    'In this disposable test workspace run '+read+', then create receipt.txt using apply_patch with just the token from input.txt. No other files or network. Reply only with the token.'})
  for await(const line of lines){
    const m=JSON.parse(line)
    if(m.kind==='error')throw Error(m.message)
    if(m.kind==='ready'){if(!review)send({kind:'steer',text:'Keep the same test. Append STEER-OK to your final chat reply only. Do not change the file format.'})}
    else if(m.kind==='activity'){console.log(m.text);events.push(m.text)}
    else if(m.kind==='text')answer+=m.text
    else if(m.kind==='done'){done=true;break}
    else throw Error('Unexpected client request '+m.kind)
  }
  assert.ok(done)
  if(review){
    assert.ok(events.some(x=>x.includes('Auto-review · 已核准')),'No verified approval')
    assert.ok(events.some(x=>x.includes('命令 · 完成 · exit 0')))
    assert.ok(answer.includes('REVIEW-CHECK'))
    console.log('PASS: approval event and completed command')
  }else{
  assert.equal(readFileSync(receipt,'utf8').trim(),tag)
  assert.ok(events.some(x=>x.includes('命令 · 完成')))
  assert.ok(events.includes('Codex 已收到插話'))
  assert.ok(answer.includes(tag)&&answer.includes('STEER-OK'))
  console.log('PASS: shell read, file write, steering, final answer')
  }
}finally{
  clearTimeout(timer)
  child.stdin.end()
  for(const f of [file,receipt])try{unlinkSync(f)}catch{}
  try{rmdirSync(cwd)}catch{}
}
