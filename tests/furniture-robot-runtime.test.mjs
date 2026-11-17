import { describe, expect, it } from 'vitest';

describe('contrato do robô para Móveis', () => {
  it('seleciona os seis slots sem precisar de ideia ou foto de estilo, sem incluir sétimo', async () => {
    const { robotImageJobs } = await import('../scripts/furniture-image-runtime.mjs');
    const catalog = [
      ...['1-moveis-fundo-branco','2-moveis-ambientada','3-moveis-editorial','4-moveis-especificacoes','5-moveis-detalhes','6-moveis-acabamento'].map(key => ({key})),
      {key:'5-referencia-1',styleReferenceUrl:'https://cdn/style.png'},
      {key:'7-moveis-extra'},
    ];
    expect(robotImageJobs(catalog, catalog.map(i=>i.key), 'moveis').map(i=>i.key)).toEqual(catalog.slice(0,6).map(i=>i.key));
    expect(robotImageJobs(catalog, ['6-moveis-acabamento'], 'moveis').map(i=>i.key)).toEqual(['6-moveis-acabamento']);
  });
  it('mantém fotos automáticas e ideias/referências dos conjuntos antigos', async () => {
    const { robotImageJobs } = await import('../scripts/furniture-image-runtime.mjs');
    const catalog=[{key:'1-fundo-branco'},{key:'5-referencia-1',ideaBrief:{tipo:'foto',texto:'Detalhe'}}];
    expect(robotImageJobs(catalog,catalog.map(i=>i.key),'padrao')).toEqual(catalog);
  });
  it('ambientada recebe somente a capa gerada; sem capa não volta às fotos do fornecedor', async () => {
    const { furnitureReferenceUrls } = await import('../scripts/furniture-image-runtime.mjs');
    expect(furnitureReferenceUrls('2-moveis-ambientada','https://cdn/cover-v1.png')).toEqual(['https://cdn/cover-v1.png']);
    expect(furnitureReferenceUrls('2-moveis-ambientada',null)).toEqual([]);
    expect(furnitureReferenceUrls('3-moveis-editorial','https://cdn/cover-v1.png')).toBeNull();
  });
});

import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

async function exerciseRobot({imageSet='moveis',email='contas.truthcommerce@gmail.com',baseAvailable=true}={}) {
  const dir=mkdtempSync(join(tmpdir(),'furniture-runtime-'));
  const home=join(dir,'auth'); mkdirSync(home);
  const claims=Buffer.from(JSON.stringify({email})).toString('base64url');
  writeFileSync(join(home,'auth.json'),JSON.stringify({tokens:{id_token:`fake.${claims}.fake`}}));
  const fake=join(dir,'codex'); const capture=join(dir,'capture.json');
  writeFileSync(fake,`#!${process.execPath}\nconst fs=require('node:fs');let prompt='';process.stdin.on('data',d=>prompt+=d);process.stdin.on('end',()=>{const args=process.argv.slice(2);const index=args.indexOf('--image');fs.writeFileSync(process.env.CAPTURE,JSON.stringify({prompt,images:args.slice(index+1).map(p=>fs.readFileSync(p,'utf8'))}));fs.writeFileSync(process.env.CODEX_HOME+'/generated_images/result.png','generated');});`);
  chmodSync(fake,0o755);
  const uploads=[]; const pathNames=[];
  const server=createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost'); pathNames.push(url.pathname);
    let text='';for await(const part of req) text+=part;
    const body=text?JSON.parse(text):{}; let response={ok:true};
    const origin=`http://127.0.0.1:${server.address().port}`;
    if(url.pathname==='/api/images/pending') response={ok:true,count:1,imageSet,products:[{id:'p',title:'Balcão',desc:'Produto real',refImageUrls:[origin+'/supplier'],hoverBaseUrl:origin+'/cover',slots:[imageSet==='moveis'?'2-moveis-ambientada':'1-fundo-branco']}]};
    if(url.pathname==='/api/images/claim') response=body.check?{ok:true,active:true}:{ok:true,claimed:true,generationId:'edit:test',claimToken:'token',refImageUrl:baseAvailable?origin+'/cover':null,editImage:{slot:imageSet==='moveis'?'2-moveis-ambientada':'1-fundo-branco',publicUrl:origin+'/old-ambient',correctionRequested:true,correctionHistory:JSON.stringify([{id:'c',text:'Parede clara sem mudar a câmera',scope:'image'}])}};
    if(url.pathname==='/api/images/upload') uploads.push(body);
    if(url.pathname==='/cover'||url.pathname==='/supplier'||url.pathname==='/old-ambient'){res.end(url.pathname);return;}
    res.setHeader('content-type','application/json');res.end(JSON.stringify(response));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let output='';
  try {
    const result=await new Promise((resolveResult,reject)=>{
      const child=spawn(process.execPath,[resolve('scripts/codex-image-robot.mjs'),'--base-url',`http://127.0.0.1:${server.address().port}`,'--token',dir],{env:{...process.env,CODEX_HOME:home,CODEX_BIN:fake,CAPTURE:capture},stdio:['ignore','pipe','pipe']});
      child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);child.on('error',reject);child.on('close',code=>resolveResult(code));
    });
    let captured=null;try{captured=JSON.parse(readFileSync(capture,'utf8'));}catch{}
    return {result,output,captured,uploads,pathNames};
  } finally {
    server.closeAllConnections();await new Promise(r=>server.close(r));
    const isolated=output.match(/Pasta do Codex deste robo: ([^\n]+)/)?.[1];
    if(isolated)rmSync(isolated,{recursive:true,force:true}); rmSync(dir,{recursive:true,force:true});
  }
}

describe('execução real do robô com gerador falso',()=>{
  it('correção do hover usa somente capa atual, preserva pedidos e envia a mesma URL',async()=>{
    const r=await exerciseRobot();expect(r.result).toBe(0);
    expect(r.captured?.images).toEqual(['/cover']);
    expect(r.captured?.prompt).toContain('Parede clara sem mudar a câmera');
    expect(r.captured?.prompt).not.toContain('EDITE A PRIMEIRA IMAGEM ANEXADA');
    expect(r.uploads).toHaveLength(1);expect(r.uploads[0].refImageUrl).toMatch(/\/cover$/);
    expect(r.uploads[0].referenceUrls).toHaveLength(1);
  },10000);
  it('conta pessoal não gera Móveis nem reivindica tarefas',async()=>{
    const r=await exerciseRobot({email:'personal@example.com'});expect(r.result).toBe(2);
    expect(r.captured).toBeNull();expect(r.uploads).toHaveLength(0);expect(r.pathNames).not.toContain('/api/images/claim');
  },10000);
  it('Padrão continua funcionando com conta pessoal e histórico de edição',async()=>{
    const r=await exerciseRobot({imageSet:'padrao',email:'personal@example.com'});expect(r.result).toBe(0);
    expect(r.captured.images).toEqual(['/old-ambient','/supplier']);expect(r.captured.prompt).toContain('EDITE A PRIMEIRA IMAGEM ANEXADA');
    expect(r.uploads).toHaveLength(1);
  },10000);
});
