import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {buildLauncherCmd,ROBOT_RUNTIME_FILES} from '../lib/robot-launcher.ts';
import {resolveCodexBin,codexInvocation} from './codex-image-lib.mjs';
const files=Object.fromEntries(await Promise.all(ROBOT_RUNTIME_FILES.map(async f=>[f,await readFile('scripts/'+f,'utf8')])));
const version=createHash('sha256').update(JSON.stringify(files)).digest('hex');
console.log('Pacote:',version);
let updated=false,polled=false;
const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.searchParams.get('token')!=='teste.windows')return res.writeHead(401).end();
  if(url.pathname.endsWith('/robot-scripts')){updated=true;res.end(JSON.stringify({files,version}));}
  else if(url.pathname.endsWith('/pending')){polled=true;res.end(JSON.stringify({ok:true,count:0,products:[]}));}
  else res.writeHead(404).end();
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
await writeFile('iniciar.cmd',buildLauncherCmd({baseUrl:'http://127.0.0.1:'+server.address().port,token:'teste.windows'}));
const child=spawn('cmd.exe',['/d','/c','iniciar.cmd'],{stdio:['ignore','pipe','pipe']});
child.stdout.on('data',b=>process.stdout.write(b));child.stderr.on('data',b=>process.stderr.write(b));
for(let i=0;i<100&&!polled;i++)await new Promise(r=>setTimeout(r,100));
spawnSync('taskkill',['/pid',String(child.pid),'/T','/F']);server.close();
console.log('Atualização:',updated,'Fila:',polled);
const cmd=spawnSync('cmd.exe',['/d','/c','codex --version'],{encoding:'utf8'});
const bin=resolveCodexBin();
const invocation=codexInvocation(bin,['--version']);
const robot=spawnSync(invocation.command,invocation.args,{encoding:'utf8'});
console.log('Terminal:',cmd.stdout,'Robô:',bin,robot.stdout,robot.error?.code);
if(!updated||!polled||cmd.status!==0||robot.status!==0||cmd.stdout.trim()!==robot.stdout.trim())process.exitCode=1;
