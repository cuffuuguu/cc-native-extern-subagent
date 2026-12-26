// A per-turn override leaves the user's config and the thread default intact.
// Only a tier advertised by this exact Codex model can be requested.
export async function speedFields(speed,model,call){
  if(!model)throw Error('Codex 目錄找不到原型號，請重新整理。')
  if(speed==null||speed==='inherit')return {}
  if(speed==='default')return {serviceTierForTurn:'default'}
  if(speed!=='fast'&&speed!=='ultrafast')throw Error('無效的 Codex 速度。')
  const tier=model.speeds?.find(id=>speed==='fast'?['priority','fast'].includes(id):id==='ultrafast')
  if(!tier)throw Error('目前型號不支援所選速度。請使用 /codex-speed 查詢。')
  const result=await call('configRequirements/read',{})
  const flags=result.requirements?.featureRequirements
  const key=speed==='ultrafast'&&result.supportsIndependentSpeedModes?'ultrafast_mode':'fast_mode'
  if(flags?.[key]===false)throw Error('目前的 Codex 管理政策不允許所選速度。')
  return {serviceTierForTurn:tier}
}
