// Thin ACP client. Only complete text submissions from the user or a delegated
// task enter session/prompt. Antigravity owns planning, tools and tool results.
const LEVELS=['none','low','medium','high','xhigh','max']
export function modelSpec(id){
  if(typeof id!=='string'||!/^(?:gemini|claude|gpt)-[a-z0-9][a-z0-9._-]{0,85}$/i.test(id)||/orchestrator/i.test(id))
    throw Error('請選擇 Google 目錄中的一般模型。')
  const level=id.split('-').at(-1)
  return LEVELS.includes(level)?{base:id.slice(0,-level.length-1),level}:{base:id,level:null}
}
const hasOption=(rows,value)=>(rows||[]).some(x=>x.value===value||hasOption(x.options,value))
function compact(s,n=120){return String(s||'').replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,n)}
export class GeminiSession{
  constructor({write,emit,cwd,model,mode='default',servers=[]}){
    if(!['default','auto'].includes(mode))throw Error('不支援的 agy 審核模式。')
    this.mode=mode
    this.write=write
    this.emit=emit
    this.cwd=cwd
    this.selected=modelSpec(model)
    this.requested=model
    this.servers=servers
    this.pending=new Map()
    this.permissions=new Map()
    this.tools=new Map()
    this.serial=0
    this.running=0
    this.revision=0
    this.closed=false
  }
  call(method,params){
    if(this.closed)return Promise.reject(Error('Antigravity 已結束。'))
    const id=++this.serial
    return new Promise((resolve,reject)=>{
      this.pending.set(id,{method,resolve,reject})
      this.write({jsonrpc:'2.0',id,method,params})
    })
  }
  async open(){
    const init=await this.call('initialize',{protocolVersion:1,clientCapabilities:{},clientInfo:{name:'native-extern-subagent-desktop',version:'0.13.3'}})
    if(init?.protocolVersion!==1)throw Error('此版本的 agy 不支援 ACP v1。')
    const session=await this.call('session/new',{cwd:this.cwd,mcpServers:this.servers})
    if(!session.sessionId)throw Error('無法建立 Antigravity 工作階段。')
    this.sessionId=session.sessionId
    this.config=session.configOptions||[]
    await this.set('mode','default')
    const options=this.config.find(o=>o.id==='model')?.options
    if(!hasOption(options,this.selected.base)&&hasOption(options,this.requested)){
      this.selected={base:this.requested,level:null}
    }
    await this.set('model',this.selected.base)
    if(this.selected.level!==null)await this.set('thought_level',this.selected.level)
    if(this.mode==='auto'&&!hasOption(this.config.find(o=>o.id==='mode')?.options,'auto'))
      throw Error('這個 agy 工作階段不支援 Auto。請確認終端沙箱及帳號，或選擇 Default 重新派工。')
    await this.set('mode',this.mode)
    this.verifyModel()
  }
  verifyModel(){
    for(const [key,value] of [['model',this.selected.base],['thought_level',this.selected.level],['mode',this.mode]]){
      if(value===null)continue
      if(this.config.find(o=>o.id===key)?.currentValue!==value)throw Error('Antigravity 的型號、思考等級或權限模式不符，未繼續。')
    }
  }
  async set(configId,value){
    const opt=this.config.find(o=>o.id===configId)
    if(opt?.currentValue===value)return
    if(!opt||!hasOption(opt.options,value))throw Error('目前 Google 帳號無法使用 '+value+'，請確認 agy 可用型號。')
    const r=await this.call('session/set_config_option',{sessionId:this.sessionId,configId,value})
    this.config=r.configOptions||[]
    if(!this.config.some(o=>o.id===configId&&o.currentValue===value))throw Error('Antigravity 未套用 '+configId+'。')
  }
  async prompt(text,steer=false){
    if(typeof text!=='string'||!text.trim()||text.length>120000)throw Error('請輸入有效的文字任務。')
    if(!this.sessionId||this.closed||this.cancelling)throw Error('Antigravity 工作階段尚未就緒或已中止。')
    if(steer&&!this.running)return false
    if(!steer&&this.running)throw Error('上一輪尚未結束，請使用插話欄。')
    this.verifyModel()
    if(!this.running){this.visible=false;this.tools.clear();this.reason=null}
    const revision=++this.revision
    this.running++
    try{
      const r=await this.call('session/prompt',{sessionId:this.sessionId,prompt:[{type:'text',text}]})
      if(revision===this.revision)this.reason=r.stopReason
    }catch(e){
      if(!this.cancelling)throw e
    }finally{this.running--}
    if(!this.running&&!this.closed){
      this.clearPermissions()
      if(this.cancelling||this.reason==='cancelled')this.emit({kind:'text',text:'\n\nAntigravity 工作已取消。'})
      else if(this.reason!=='end_turn')throw Error('Antigravity 回合未完成（'+compact(this.reason||'unknown',60)+'）。')
      else if(!this.visible)this.emit({kind:'text',text:'Antigravity 已結束本輪，沒有公開文字回覆。'})
      this.cancelling=false
      this.emit({kind:'done'})
    }
    return true
  }
  update(u){
    if(!this.running||this.cancelling)return
    switch(u?.sessionUpdate){
      case 'agent_message_chunk':
        if(u.content?.type==='text'&&typeof u.content.text==='string'&&u.content.text){
          this.visible=true
          this.emit({kind:'text',text:u.content.text})
        }
        break
      case 'tool_call':
      case 'tool_call_update':{
        if(!u.toolCallId)break
        const old=this.tools.get(u.toolCallId)||{}
        const t={...old,...u}
        this.tools.set(u.toolCallId,t)
        if(!old.toolCallId||old.status!==u.status&&['completed','failed'].includes(u.status)){
          const label={read:'讀取',edit:'編輯',execute:'命令',search:'搜尋',delete:'刪除',move:'移動',fetch:'擷取'}[t.kind]||'工具'
          const status={completed:'完成',failed:'失敗',in_progress:'執行中'}[t.status]||'已提出'
          this.emit({kind:'activity',boundary:!old.toolCallId,label,status:t.status||'pending',text:'agy '+label+' · '+status})
        }
        break
      }
      case 'plan':
        if(Array.isArray(u.entries))this.emit({kind:'activity',label:'計畫 '+u.entries.filter(x=>x.status==='completed').length+'/'+u.entries.length,status:'plan'})
        break
      // Private thoughts, metadata and raw tool output stay inside agy.
    }
  }
  request(id,p){
    const options=p.options||[]
    const allow=options.find(o=>o.kind==='allow_once')?.optionId
    const reject=options.find(o=>o.kind==='reject_once')?.optionId
    const tool={...this.tools.get(p.toolCall?.toolCallId),...p.toolCall}
    // Escape direction controls visibly, before applying the prompt size limit.
    const info=JSON.stringify({title:tool.title,kind:tool.kind,locations:tool.locations,input:tool.rawInput,content:tool.content})
      .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))
    if(!this.running||this.cancelling||!allow||!info||info==='{}'||info.length>6000){
      this.replyPermission(id,null)
      this.emit({kind:'activity',notice:true,text:'agy 授權資料不完整、過長或缺少單次選項，已拒絕',status:'failed'})
      return
    }
    const ref='p'+(++this.serial)
    this.permissions.set(ref,{id,allow,reject})
    this.emit({kind:'permission',ref,detail:info})
  }
  decide(ref,allowed){
    const p=this.permissions.get(ref)
    if(!p)return
    this.permissions.delete(ref)
    this.replyPermission(p.id,allowed===true?p.allow:p.reject)
  }
  replyPermission(id,optionId){
    this.write({jsonrpc:'2.0',id,result:{outcome:optionId?{outcome:'selected',optionId}:{outcome:'cancelled'}}})
  }
  clearPermissions(){
    for(const {id} of this.permissions.values())this.replyPermission(id,null)
    this.permissions.clear()
  }
  cancel(){
    if(!this.running||this.cancelling||this.closed)return
    this.cancelling=true
    this.clearPermissions()
    this.write({jsonrpc:'2.0',method:'session/cancel',params:{sessionId:this.sessionId}})
  }
  close(){
    if(this.closed)return
    this.cancel()
    this.clearPermissions()
    this.closed=true
    for(const p of this.pending.values())p.reject(Error('Antigravity 連線已關閉。'))
    this.pending.clear()
  }
  receive(msg){
    if(this.closed)return
    const {id,method,params:p={}}=msg
    if(!method){
      const entry=this.pending.get(id)
      if(!entry)return
      this.pending.delete(id)
      if(msg.error){
        const reason=String(msg.error.message||'')
        const hint=/quota|exhaust|credit|rate limit/i.test(reason)?'請檢查 Google 用量。':/auth|login|sign.?in/i.test(reason)?'請先用 Google 登入 agy。':'請檢查 agy 版本和模型設定。'
        entry.reject(Error('Antigravity '+entry.method+' 失敗（'+msg.error.code+'）。'+hint))
      }else entry.resolve(msg.result)
      return
    }
    if(method==='session/request_permission'&&id!=null){
      if(this.sessionId&&p.sessionId===this.sessionId)this.request(id,p)
      else this.replyPermission(id,null)
    }else if(id!=null){
      this.write({jsonrpc:'2.0',id,error:{code:-32601,message:'Client capability unavailable'}})
    }else if(method==='session/update'&&this.sessionId&&p.sessionId===this.sessionId){
      if(p.update?.sessionUpdate==='config_option_update'&&Array.isArray(p.update.configOptions)){
        this.config=p.update.configOptions
        if(this.running)this.verifyModel()
      }
      this.update(p.update)
    }
  }
}
