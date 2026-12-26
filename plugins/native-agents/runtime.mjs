import {execFileSync} from 'node:child_process'
import {accessSync,constants,existsSync,statSync} from 'node:fs'
import {homedir} from 'node:os'
import {isAbsolute,join,posix,win32} from 'node:path'

const common=['PATH','HOME','LANG','TEMP','TMP']
const windows=['PATHEXT','SYSTEMROOT','COMSPEC','WINDIR','USERPROFILE','HOMEDRIVE','HOMEPATH','USERNAME','USERDOMAIN','LOCALAPPDATA','APPDATA','PROGRAMDATA','PROGRAMFILES','PROGRAMFILES(X86)','SYSTEMDRIVE','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE']
const linux=['USER','LOGNAME','SHELL','LC_ALL','LC_CTYPE','TMPDIR','XDG_RUNTIME_DIR','XDG_DATA_HOME','XDG_CONFIG_HOME','XDG_CACHE_HOME','XDG_STATE_HOME','DBUS_SESSION_BUS_ADDRESS']

export function runtimeEnv(provider,platform=process.platform,env=process.env){
  if(!['linux','win32'].includes(platform))throw Error('此版本僅支援 Windows 和 Linux。')
  const keys=new Set([...common,...(platform==='win32'?windows:linux)])
  if(provider==='codex'&&isAbsolute(env.CODEX_HOME||''))keys.add('CODEX_HOME')
  const clean=Object.fromEntries(Object.entries(env).filter(([key])=>keys.has(platform==='win32'?key.toUpperCase():key)))
  // Networking changes the provider's trust boundary. Only inherit on explicit
  // opt-in, and never forward a proxy URL with credentials or a query string.
  if(env.NATIVE_EXTERN_NETWORK_ENV==='1'){
    for(const [key,value] of Object.entries(env)){
      const name=key.toUpperCase()
      if(!['HTTPS_PROXY','HTTP_PROXY','NO_PROXY','SSL_CERT_FILE'].includes(name))continue
      if(platform==='linux'&&key!==name&&key!==name.toLowerCase())continue
      if(typeof value!=='string'||!value||/[\x00-\x1f\x7f]/.test(value))continue
      if(name==='SSL_CERT_FILE'){
        if(!(platform==='win32'?win32:posix).isAbsolute(value))continue
      }else if(name==='NO_PROXY'){
        if(!/^[a-z0-9.,:*_ \[\]\/-]+$/i.test(value))continue
      }else{
        if(!/^https?:\/\/[^\/@?#\\\s]+\/?$/i.test(value))continue
        try{new URL(value)}catch{continue}
      }
      clean[key]=value
    }
  }
  if(platform==='linux'){
    // Ignore relative PATH entries and WSL's Windows launchers. A relative
    // lookup must not run a file from the delegated project's working tree.
    const paths=(clean.PATH||'').split(':')
    const home=clean.HOME||homedir()
    if(posix.isAbsolute(home))paths.push(posix.join(home,'.local','bin'))
    paths.push('/usr/local/bin','/usr/bin','/bin')
    clean.PATH=[...new Set(paths.filter(dir=>posix.isAbsolute(dir)&&!/^\/mnt\/[a-z]\//i.test(dir)))].join(':')
  }
  return clean
}
export function linuxBinary(name,env){
  if(!['agy','codex'].includes(name))throw Error('不支援的執行檔。')
  for(const dir of env.PATH.split(':')){
    if(!dir.startsWith('/'))continue
    const file=join(dir,name)
    try{
      if(!statSync(file).isFile())continue
      accessSync(file,constants.X_OK)
      return file
    }catch{}
  }
  throw Error('找不到 Linux 版 '+name+'，請檢查 Claude Code 的 PATH。')
}
export function agyBinary(env){
  return process.platform==='linux'?linuxBinary('agy',env):join(homedir(),'AppData','Local','agy','bin','agy.exe')
}
export function codexBinary(opts){
  if(process.platform==='linux')return linuxBinary('codex',opts.env)
  const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const root=execFileSync(shell,['-NoProfile','-NonInteractive','-Command','(Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation'],opts).trim()
  const file=join(root,'app','resources','codex.exe')
  if(!root||!existsSync(file))throw Error('找不到 Codex 桌面版。')
  return file
}

export async function verifySandbox(call,file,opts,platform=process.platform,run=execFileSync){
  if(platform==='win32'){
    if((await call('windowsSandbox/readiness',{})).status!=='ready')throw Error('Windows Codex 沙箱未就緒，請在 Codex 完成設定。')
    return
  }
  if(platform!=='linux')throw Error('沒有可用的沙箱檢查。')
  try{
    run(file,['sandbox','--','/usr/bin/true'],opts)
  }catch{
    throw Error('Linux Codex 沙箱測試失敗。請確認 codex sandbox -- /usr/bin/true 可執行，並檢查 bubblewrap 支援。')
  }
}
