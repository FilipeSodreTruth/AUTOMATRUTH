// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { defaultListing, useMeetingQuotes, MeetingMarketplace } from "@/components/MeetingMarketplace";
import { emptyScenario } from "@/lib/sales-meeting";
import { GET } from "@/app/api/ml/category-tree/route";

const { ml, user } = vi.hoisted(()=>({ ml:vi.fn(), user:vi.fn() }));
vi.mock("@/lib/meli-client",()=>({meliFetchCached:ml}));
vi.mock("@/lib/session",()=>({getSessionUser:user,isCliente:(u:{role:string})=>u.role==="cliente"}));

const rootNode = {id:"MLB1430",name:"Calçados, Roupas e Bolsas"};
const leaf = {id:"MLB278112",name:"Pijamas"};
const path = [rootNode,leaf];
const request = (id="")=>GET(new Request("http://localhost/api/ml/category-tree"+(id?"?parent="+encodeURIComponent(id):"")));
const details = (allowed=true)=>({...leaf,path_from_root:path,children_categories:[],settings:{listing_allowed:allowed,status:"enabled"}});
beforeEach(()=>{
  user.mockResolvedValue({role:"operador"});
  ml.mockReset().mockImplementation(async (url:string)=>{
    if(url==="/sites/MLB/categories") return {ok:true,body:[rootNode]};
    if(url==="/categories/MLB1430") return {ok:true,body:{...rootNode,path_from_root:[rootNode],settings:{listing_allowed:false},children_categories:[leaf]}};
    if(url==="/categories/MLB278112") return {ok:true,body:details()};
    throw new Error("unexpected URL");
  });
});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});

test("somente operadores autenticados navegam por IDs brasileiros válidos",async()=>{
  user.mockResolvedValueOnce(null).mockResolvedValueOnce({role:"cliente"});
  expect((await request()).status).toBe(401);
  expect((await request()).status).toBe(403);
  for(const id of ["MLA1430","../users","MLB1430?x=y"]) expect((await request(id)).status).toBe(400);
  expect(ml).not.toHaveBeenCalled();
});

test("raiz, ramo e categoria final vêm da árvore oficial",async()=>{
  expect(await (await request()).json()).toMatchObject({children:[rootNode],selectable:false});
  expect(await (await request(rootNode.id)).json()).toMatchObject({children:[leaf],selectable:false});
  expect(await (await request(leaf.id)).json()).toMatchObject({children:[],path,selectable:true});
});

test("bloqueia categoria desabilitada e trata dados incompletos como erro",async()=>{
  ml.mockResolvedValueOnce({ok:true,body:details(false)})
    .mockResolvedValueOnce({ok:true,body:{...details(),children_categories:null}})
    .mockResolvedValueOnce({ok:false,status:429,body:{}});
  expect((await (await request(leaf.id)).json()).selectable).toBe(false);
  expect((await request(leaf.id)).status).toBe(502);
  expect((await request()).status).toBe(429);
});

test("navega e confirma Pijamas sem depender do preditor, recotando só depois de confirmar",async()=>{
  vi.useFakeTimers();
  vi.stubGlobal("React",React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const host=document.createElement("div");
  document.body.append(host);
  const root=createRoot(host);
  const sent:string[]=[];
  vi.stubGlobal("fetch",async (url:string,init:RequestInit)=>{
    const target=new URL(url,"http://localhost");
    if(target.pathname==="/api/ml/category-tree") return GET(new Request(target));
    if(target.pathname==="/api/pre-venda/cotacao"){
      sent.push(JSON.parse(String(init.body)).categoryId);
      return Response.json({quote:{total:6.3,commission:14,fee:0,freight:13.85}});
    }
    return Response.json({suggestions:[]});
  });
  function Tester(){
    const [listing,update]=React.useState(defaultListing);
    const quotes=useMeetingQuotes({...emptyScenario,name:"Camisa Pijama",price:"45"},[],listing);
    return React.createElement(MeetingMarketplace,{listing,update,quotes,price:"45"});
  }
  async function click(label:string){
    const button=Array.from(host.querySelectorAll("button")).find(b=>b.textContent?.includes(label));
    expect(button,label).toBeDefined();
    await act(async()=>button!.click());
  }
  try{
    await act(async()=>root.render(React.createElement(Tester)));
    await act(async()=>vi.advanceTimersByTimeAsync(700));
    await click("Navegar por categorias");
    await click(rootNode.name);
    await click(leaf.name);
    await act(async()=>vi.advanceTimersByTimeAsync(500));
    expect(sent).toEqual([]);
    await click("Usar categoria");
    await act(async()=>vi.advanceTimersByTimeAsync(600));
    expect(sent).toEqual([leaf.id]);
    expect(host.textContent).toContain("Comissão 14%");
  }finally{
    await act(async()=>root.unmount());
    host.remove();
  }
});
