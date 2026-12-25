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

async function exerciseRobot({imageSet='moveis',email='contas.truthcommerce@gmail.com',baseAvailable=true,slot,referenceCount=1,styleGuide=false,guideAvailable=true,editing=true,codexRefs,codexModel,reviewerReference=false,failWith=null,fakeVersion=null}={}) {
  const slotKey=slot || (imageSet==='moveis'?'2-moveis-ambientada':'1-fundo-branco');
  const dir=mkdtempSync(join(tmpdir(),'furniture-runtime-'));
  const home=join(dir,'auth'); mkdirSync(home);
  const claims=Buffer.from(JSON.stringify({email})).toString('base64url');
  writeFileSync(join(home,'auth.json'),JSON.stringify({tokens:{id_token:`fake.${claims}.fake`}}));
  const fake=join(dir,'codex'); const capture=join(dir,'capture.json');
  writeFileSync(fake,`#!${process.execPath}\nconst fs=require('node:fs');let prompt='';process.stdin.on('data',d=>prompt+=d);process.stdin.on('end',()=>{const args=process.argv.slice(2);const index=args.indexOf('--image');fs.writeFileSync(process.env.CAPTURE,JSON.stringify({prompt,args,images:args.slice(index+1).map(p=>fs.readFileSync(p,'utf8'))}));fs.writeFileSync(process.env.CODEX_HOME+'/generated_images/result.png','generated');});`);
  if(failWith) writeFileSync(fake,`#!${process.execPath}\nif(process.argv.includes('--version')){console.log(${JSON.stringify(fakeVersion||'')});process.exit(0);}process.stdin.resume();process.stdin.on('end',()=>{console.error(${JSON.stringify(failWith)});process.exit(1);});`);
  chmodSync(fake,0o755);
  const uploads=[]; const pathNames=[]; const claimBodies=[]; const usage=[]; const robotErrors=[];
  const server=createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost'); pathNames.push(url.pathname);
    let text='';for await(const part of req) text+=part;
    const body=text?JSON.parse(text):{}; let response={ok:true};
    const origin=`http://127.0.0.1:${server.address().port}`;
    if(url.pathname==='/api/images/pending') response={ok:true,count:1,imageSet,products:[{id:'p',title:'Balcão',desc:'Produto real',refImageUrls:Array.from({length:referenceCount},(_,i)=>origin+(i?`/supplier-${i+1}`:'/supplier')),hoverBaseUrl:origin+'/cover',slots:[slotKey],...(styleGuide?{furnitureStyleReferences:{[slotKey]:origin+'/style-guide'}}:{})}]};
    if(url.pathname==='/api/images/claim') {
      claimBodies.push(body);
      response=body.check?{ok:true,active:true}:{ok:true,claimed:true,generationId:'edit:test',claimToken:'token',refImageUrl:baseAvailable?origin+'/cover':null,...(editing?{editImage:{slot:slotKey,publicUrl:origin+'/old-ambient',correctionRequested:true,correctionHistory:JSON.stringify([{id:'c',text:'Parede clara sem mudar a câmera',scope:'image',...(reviewerReference?{referenceUrl:origin+'/reviewer-detail'}:{})}])}}:{})};
    }
    if(url.pathname==='/api/images/upload') uploads.push(body);
    if(url.pathname==='/api/images/usage') usage.push(body);
    if(url.pathname==='/api/images/robot-error') robotErrors.push(body);
    if(url.pathname==='/style-guide'&&!guideAvailable){res.statusCode=503;res.end('guide unavailable');return;}
    if(/^\/(cover|supplier(?:-\d+)?|old-ambient|style-guide|reviewer-detail)$/.test(url.pathname)){res.end(url.pathname);return;}
    res.setHeader('content-type','application/json');res.end(JSON.stringify(response));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let output='';
  try {
    const result=await new Promise((resolveResult,reject)=>{
      const env={...process.env,CODEX_HOME:home,CODEX_BIN:fake,CAPTURE:capture};
      if(codexModel===undefined)delete env.CODEX_MODEL;else env.CODEX_MODEL=codexModel;
      if(codexRefs===undefined)delete env.CODEX_REFS;else env.CODEX_REFS=String(codexRefs);
      const child=spawn(process.execPath,[resolve('scripts/codex-image-robot.mjs'),'--base-url',`http://127.0.0.1:${server.address().port}`,'--token',dir],{env,stdio:['ignore','pipe','pipe']});
      child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);child.on('error',reject);child.on('close',code=>resolveResult(code));
    });
    let captured=null;try{captured=JSON.parse(readFileSync(capture,'utf8'));}catch{}
    return {result,output,captured,uploads,pathNames,claimBodies,usage,robotErrors};
  } finally {
    server.closeAllConnections();await new Promise(r=>server.close(r));
    // So apaga a pasta ISOLADA do robo (nunca um perfil compartilhado/real).
    const isolated=output.match(/Pasta do Codex deste robo: (\S+)/)?.[1];
    if(isolated&&isolated.includes('.codex-automatruth-'))rmSync(isolated,{recursive:true,force:true}); rmSync(dir,{recursive:true,force:true});
  }
}

describe('execução real do robô com gerador falso',()=>{
  // 2026-12-02: a falha so aparecia no terminal do operador. Agora o robo envia
  // o motivo ao app (/usage?tab=erros) antes de parar.
  // 2026-12-03: Windows do operador chamava um Codex antigo (0.154) -> 400.
  it('Codex antigo: avisa na abertura e manda o erro como desatualizado',async()=>{
    const erro='ERROR: unexpected status 400 Bad Request: {"error":{"code":"model_not_found","subreason":"model_not_in_accessible_catalog"}}';
    const r=await exerciseRobot({imageSet:'padrao',editing:false,failWith:erro,fakeVersion:'codex-cli 0.154.0'});
    expect(r.result).toBe(3);
    expect(r.output).toContain('ATENCAO: este Codex (codex-cli 0.154.0) e antigo');
    expect(r.robotErrors[0].codexVersion).toBe('codex-cli 0.154.0');
    expect(r.robotErrors[0].error).toContain('npm install -g @openai/codex@latest');
  },15000);
  it('envia ao app o erro 400 do Codex antes de parar',async()=>{
    const erro='ERROR: unexpected status 400 Bad Request: {"error":{"code":"model_not_found","subreason":"model_not_in_accessible_catalog"}}';
    const r=await exerciseRobot({imageSet:'padrao',editing:false,failWith:erro});
    expect(r.result).toBe(3);
    expect(r.robotErrors).toHaveLength(1);
    expect(r.robotErrors[0]).toMatchObject({fase:'geracao',productId:'p',slot:'1-fundo-branco',codexAccountEmail:'contas.truthcommerce@gmail.com'});
    expect(r.robotErrors[0].error).toContain('model_not_in_accessible_catalog');
    expect(r.robotErrors[0].model).toBeTruthy();
    expect(r.robotErrors[0].platform).toContain(process.platform);
    expect(['isolado','compartilhado']).toContain(r.robotErrors[0].profileMode);
  },15000);

  it('anexa seis fotos reais e a guia por último sem contaminar contagem e auditoria',async()=>{
    const r=await exerciseRobot({slot:'3-moveis-editorial',referenceCount:8,styleGuide:true,editing:false});
    expect(r.result).toBe(0);
    expect(r.captured?.images).toEqual(['/supplier','/supplier-2','/supplier-3','/supplier-4','/supplier-5','/supplier-6','/style-guide']);
    expect(r.captured.prompt).toContain('Fotos de referência do produto anexadas: 6.');
    expect(r.captured.prompt).not.toContain('Fotos de referência do produto anexadas: 7.');
    expect(r.captured.prompt).toMatch(/(?:últimas|última)\s+1\b[^\n]*guias? visua/i);
    expect(r.uploads).toHaveLength(1);
    expect(r.uploads[0].refImageUrl).toMatch(/\/supplier$/);
    expect(r.uploads[0].referenceUrls.map(url=>new URL(url).pathname)).toEqual(['/supplier','/supplier-2','/supplier-3','/supplier-4','/supplier-5','/supplier-6']);
    expect(r.uploads[0]).toMatchObject({generationId:'edit:test',claimToken:'token',codexAccountEmail:'contas.truthcommerce@gmail.com'});
    expect(r.usage).toHaveLength(1);
  },10000);
  it.each(['3-moveis-editorial','4-moveis-especificacoes','5-moveis-detalhes','6-moveis-acabamento'])('envia a guia do slot gráfico %s',async(slot)=>{
    const r=await exerciseRobot({slot,styleGuide:true,editing:false});
    expect(r.captured?.images).toEqual(['/supplier','/style-guide']);
  },10000);
  it.each(['1-moveis-fundo-branco','2-moveis-ambientada'])('ignora guia indevida no slot fotográfico %s',async(slot)=>{
    const r=await exerciseRobot({slot,referenceCount:6,styleGuide:true,editing:false});
    expect(r.captured?.images).toEqual(slot==='2-moveis-ambientada'?['/cover']:['/supplier','/supplier-2','/supplier-3','/supplier-4','/supplier-5','/supplier-6']);
    expect(r.pathNames).not.toContain('/style-guide');
  },10000);
  it('servidor antigo sem guia mantém as seis referências reais de Móveis',async()=>{
    const r=await exerciseRobot({slot:'3-moveis-editorial',referenceCount:6,editing:false});
    expect(r.captured?.images).toEqual(['/supplier','/supplier-2','/supplier-3','/supplier-4','/supplier-5','/supplier-6']);
  },10000);
  it.each(['padrao','roupa'])('%s mantém três fotos por padrão e ignora guias de Móveis',async(imageSet)=>{
    const r=await exerciseRobot({imageSet,referenceCount:6,styleGuide:true,editing:false,email:'personal@example.com'});
    expect(r.captured?.images).toEqual(['/supplier','/supplier-2','/supplier-3']);
    expect(r.pathNames).not.toContain('/style-guide');
  },10000);
  it.each([{codexRefs:2,count:2},{codexRefs:20,count:6},{codexRefs:'invalid',count:6}])('Móveis respeita override válido com teto seis ($codexRefs)',async({codexRefs,count})=>{
    const r=await exerciseRobot({slot:'3-moveis-editorial',referenceCount:8,editing:false,codexRefs});
    expect(r.captured?.images).toHaveLength(count);
  },10000);
  it('preserva edição e referências obrigatórias antes da guia final',async()=>{
    const r=await exerciseRobot({slot:'3-moveis-editorial',referenceCount:6,styleGuide:true,reviewerReference:true,codexRefs:2});
    expect(r.captured?.images).toEqual(['/old-ambient','/reviewer-detail','/supplier','/supplier-2','/supplier-3','/supplier-4','/supplier-5','/supplier-6','/style-guide']);
    expect(r.captured.prompt).toContain('EDITE A PRIMEIRA IMAGEM ANEXADA');
    expect(r.captured.prompt).toContain('Parede clara sem mudar a câmera');
    expect(r.captured.prompt).toMatch(/(?:última|ultima|Imagem 9).*?(?:guia|estilo)/i);
    expect(r.uploads[0].referenceUrls).toHaveLength(8);
    expect(r.uploads[0].appliedCorrections).toEqual([expect.objectContaining({id:'c',referenceUrl:expect.stringMatching(/\/reviewer-detail$/)})]);
  },10000);
  it('falha de download da guia libera a mesma geração sem executar Codex',async()=>{
    const r=await exerciseRobot({slot:'3-moveis-editorial',styleGuide:true,guideAvailable:false,editing:false});
    expect(r.result).toBe(0);
    expect(r.captured).toBeNull();expect(r.uploads).toHaveLength(0);expect(r.usage).toHaveLength(0);
    expect(r.claimBodies).toContainEqual({productId:'p',slot:'3-moveis-editorial',release:true,generationId:'edit:test'});
  },10000);
  it('correção do hover usa somente capa atual, preserva pedidos e envia a mesma URL',async()=>{
    const r=await exerciseRobot();expect(r.result).toBe(0);
    expect(r.captured?.images).toEqual(['/cover']);
    expect(r.captured?.prompt).toContain('Parede clara sem mudar a câmera');
    expect(r.captured?.prompt).not.toContain('EDITE A PRIMEIRA IMAGEM ANEXADA');
    expect(r.uploads).toHaveLength(1);expect(r.uploads[0].refImageUrl).toMatch(/\/cover$/);
    expect(r.uploads[0].referenceUrls).toHaveLength(1);
  },10000);
  it('hover sem capa fixada no claim libera a geração sem usar fornecedor',async()=>{
    const r=await exerciseRobot({baseAvailable:false,referenceCount:6,styleGuide:true});
    expect(r.captured).toBeNull();expect(r.uploads).toHaveLength(0);
    expect(r.claimBodies).toContainEqual({productId:'p',slot:'2-moveis-ambientada',release:true,generationId:'edit:test'});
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


describe('modelo automático e limite da ferramenta de Móveis',()=>{
  it.each(['1-moveis-fundo-branco','2-moveis-ambientada','3-moveis-editorial','4-moveis-especificacoes','5-moveis-detalhes','6-moveis-acabamento'])('usa GPT-6.1 Terra no slot %s',async(slot)=>{
    const r=await exerciseRobot({slot,referenceCount:6,styleGuide:true,editing:false});
    expect(r.captured.args).toContain('model="gpt-6.1-terra"');
    expect(r.captured.prompt).toContain('no máximo 5 imagens');
  },10000);
  it.each(['padrao','roupa'])('usa GPT-6.1 Terra em %s',async(imageSet)=>{
    const r=await exerciseRobot({imageSet,email:'personal@example.com',editing:false});
    expect(r.captured.args).toContain('model="gpt-6.1-terra"');
  },10000);
  it('mantém override explícito sem mudar o padrão dos outros conjuntos',async()=>{
    const r=await exerciseRobot({slot:'3-moveis-editorial',editing:false,codexModel:'override-test'});
    expect(r.captured.args).toContain('model="override-test"');
  },10000);
  it('instrui a preservar a primeira imagem da edição e a última guia no limite de cinco',async()=>{
    const r=await exerciseRobot({slot:'6-moveis-acabamento',referenceCount:6,styleGuide:true,editing:true});
    expect(r.captured.prompt).toContain('no máximo 5 imagens');
    expect(r.captured.prompt).toContain('PRIMEIRA imagem');
    expect(r.captured.prompt).toContain('ÚLTIMA imagem');
  },10000);
});
