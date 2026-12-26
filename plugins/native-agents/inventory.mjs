import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {homedir,tmpdir} from 'node:os'
import {runtimeEnv,agyBinary} from './runtime.mjs'
import {isAbsolute,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {modelSpec} from './acp-session.mjs'

// Preserve old addresses only when the exact original target is present.
const stable=new Map([
  ['gpt-6.3-astra','gpt'],['gpt-6-luna','gpt-luna'],
  ['gemini-4-neon','gemini'],['gemini-4-carbon','gemini-carbon'],
  ['gemini-helium','gemini-helium'],['gemini-4-hydrogen','gemini-hydrogen']
])
const slug=id=>id.replace(/[._]+/g,'-').replace(/-+/g,'-')
function unique(entries){
  const names=new Set()
  return entries.filter(({name})=>{
    if(!/^[a-z0-9][a-z0-9-]{0,60}$/.test(name)||names.has(name))return false
    names.add(name)
    return true
  })
}
export function speedOptions(m){
  const tiers=m.service_tiers??m.serviceTiers??[]
  const ids=Array.isArray(tiers)?tiers.map(t=>t?.id).filter(Boolean):[]
  const extra=m.additional_speed_tiers??m.additionalSpeedTiers
  if(!ids.length&&Array.isArray(extra))ids.push(...extra)
  return [...(ids.includes('priority')?['priority']:ids.includes('fast')?['fast']:[]),
    ...(ids.includes('ultrafast')?['ultrafast']:[])]
}
// Claude Agent.effort accepts only these settings. Provider-specific modes
// such as automatic delegation must never be inferred from "max".
const nativeLevels=['low','medium','high','xhigh','max']
export function effortOptions(model){
  const raw=model.supported_reasoning_levels??model.supportedReasoningEfforts??[]
  if(!Array.isArray(raw))return []
  const levels=new Set(raw.map(v=>v?.effort??v?.reasoningEffort??v))
  return nativeLevels.filter(level=>levels.has(level))
}
export function codexEffort(model,requested){
  if(!model)throw Error('Codex 目錄找不到原型號。')
  if(requested==null)return model.id==='gpt-6-luna'&&model.efforts?.includes('low')?'low':undefined
  if(!nativeLevels.includes(requested)||!model.efforts?.includes(requested))
    throw Error(model.id+' 未提供所選推理強度，請重新整理目錄。')
  return requested
}
export function codexRows(models){
  return unique(models.filter(m=>m.visibility==='list'&&!m.hidden&&
    typeof m.slug==='string'&&/^[a-z0-9][a-z0-9._-]{0,70}$/.test(m.slug))
    .sort((a,b)=>a.priority-b.priority).map(m=>{
      const id=m.slug
      const label=String(m.display_name||id).replace(/^gpt-([\d.]+)[ -]/i,'GPT-$1 ').replace(/[^a-zA-Z0-9. ()_-]/g,'').slice(0,68)
      const speeds=speedOptions(m)
      return {name:stable.get(id)||'codex-'+slug(id),id,label:label||id,efforts:effortOptions(m),...(speeds.length?{speeds}:{})}
    }))
}
export function readCodex(){
  const dir=isAbsolute(process.env.CODEX_HOME||'')?process.env.CODEX_HOME:join(homedir(),'.codex')
  const file=join(dir,'models_cache.json')
  return codexRows(JSON.parse(readFileSync(file,'utf8')).models)
}
export function agyRows(output){
  const grouped=new Map(),levels=['low',null,'none','medium','high','xhigh','max']
  for(const line of output.split(/\r?\n/)){
    const pair=line.trim().match(/^((?:gemini|claude|gpt)-[a-z0-9._-]+)\s+((?:Gemini|Claude|GPT)[ -][a-zA-Z0-9. ()_-]{1,65})$/)
    if(!pair||pair[1].split('-')[0]!==pair[2].toLowerCase().split(/[ -]/)[0])continue
    const id=pair[1]
    let spec
    try{spec=modelSpec(id)}catch{continue}
    const {base,level}=spec
    if(!grouped.has(base))grouped.set(base,new Map())
    grouped.get(base).set(level,{id,label:pair[2]})
  }
  return unique([...grouped].map(([base,variants])=>{
    const {id,label}=variants.get(levels.find(level=>variants.has(level)))
    const efforts=nativeLevels.filter(level=>variants.has(level))
    return {name:base.startsWith('gemini-')&&stable.has(base)?stable.get(base):'agy-'+slug(base),id,label,
      efforts,variants:Object.fromEntries(efforts.map(level=>[level,variants.get(level).id]))}
  }))
}
function readAgy(){
  const env=runtimeEnv('agy')
  const exe=agyBinary(env)
  return agyRows(execFileSync(exe,['models'],{cwd:tmpdir(),env,encoding:'utf8',windowsHide:true,timeout:12000,stdio:['ignore','pipe','ignore']}))
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const result={}
  try{result.codex=readCodex()}catch{}
  if(process.argv[2]==='--agy')try{result.agy=readAgy()}catch{}
  console.log(JSON.stringify(result))
}
