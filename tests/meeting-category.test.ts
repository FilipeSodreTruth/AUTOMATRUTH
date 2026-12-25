// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { POST } from "@/app/api/ml/category-search/route";
import { defaultListing, useMeetingQuotes } from "@/components/MeetingMarketplace";
import { emptyScenario } from "@/lib/sales-meeting";

const { ml } = vi.hoisted(() => ({ ml:vi.fn() }));
vi.mock("@/lib/meli-client", () => ({ meliFetch:ml }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => ({role:"operador"}), isCliente:()=>false }));

const search = (query = "Camisa Pijama") => POST(new Request("http://localhost/api/ml/category-search",{
  method:"POST",body:JSON.stringify({query, byCode:/^mlb/i.test(query)})
}));
beforeEach(()=>{ ml.mockReset(); });
afterEach(()=>{ vi.unstubAllGlobals(); vi.useRealTimers(); });

test("uma falha de autorização do ML não equivale a uma busca vazia", async()=>{
  ml.mockResolvedValue({ok:false,status:401,body:{message:"private"}});
  const response = await search();
  expect(response.status).toBe(502);
  const data=await response.json();
  expect(data.error).toMatch(/conexão/i);
  expect(data.error).not.toContain("private");
});
test("lista vazia só em uma resposta válida sem sugestões",async()=>{
  ml.mockResolvedValueOnce({ok:true,body:[]});
  expect(await (await search()).json()).toEqual({ok:true,suggestions:[]});
  ml.mockRejectedValueOnce(new Error("connection closed"));
  expect((await search()).status).toBe(503);
});
test("busca por código confirma a categoria diretamente",async()=>{
  ml.mockImplementation(async (path:string)=>path==="/categories/MLB278112"
    ? {ok:true,body:{id:"MLB278112",name:"Pijamas",children_categories:[],path_from_root:[{id:"MLB278112",name:"Pijamas"}]}}
    : {ok:true,body:[]});
  expect((await (await search("mlb278112")).json()).suggestions).toMatchObject([{categoryId:"MLB278112",categoryName:"Pijamas"}]);
});
test("preserva o motivo da falha e recupera Pijamas ao tentar de novo",async()=>{
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const root=createRoot(document.createElement("div"));
  let quotes!: ReturnType<typeof useMeetingQuotes>;
  function Tester() {
    quotes=useMeetingQuotes({...emptyScenario,name:"Camisa Pijama",price:"45"},[],defaultListing);
    return null;
  }
  vi.stubGlobal("fetch",async (path:string,init:RequestInit) => path.endsWith("category-search")
    ? search(JSON.parse(String(init.body)).query)
    : Response.json({quote:{total:6.3,commission:14,fee:0,freight:13.85}}));
  ml.mockResolvedValueOnce({ok:false,status:429,body:{}});
  try {
    await act(async()=>root.render(React.createElement(Tester)));
    await act(async()=>vi.advanceTimersByTimeAsync(600));
    expect(quotes.message).toMatch(/limite/i);
    expect(quotes.rows).toEqual({});
    ml.mockResolvedValueOnce({ok:true,body:[
      {category_id:"MLB278112",category_name:"Pijamas"},{category_id:"MLB278114",category_name:"Camisolas"}
    ]}).mockResolvedValue({ok:false,status:500,body:{}});
    await act(async()=>quotes.retry());
    await act(async()=>vi.advanceTimersByTimeAsync(600));
    expect(quotes.category?.categoryId).toBe("MLB278112");
    await act(async()=>vi.advanceTimersByTimeAsync(500));
    expect(quotes.rows[45]?.commission).toBe(14);
  } finally { await act(async()=>root.unmount()); }
});

test("recupera uma interrupção temporária sem apagar o nome do produto",async()=>{
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const root=createRoot(document.createElement("div"));
  let quotes!: ReturnType<typeof useMeetingQuotes>;
  function Tester() {
    quotes=useMeetingQuotes({...emptyScenario,name:"Camisa Pijama"},[],defaultListing);
    return null;
  }
  vi.stubGlobal("fetch",vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValueOnce(Response.json({ok:true,suggestions:[
      {categoryName:"Pijamas",categoryId:"MLB278112",categoryPath:[]}
    ]})));
  try {
    await act(async()=>root.render(React.createElement(Tester)));
    await act(async()=>vi.advanceTimersByTimeAsync(2500));
    expect(quotes.category?.categoryId).toBe("MLB278112");
  } finally { await act(async()=>root.unmount()); }
});

test("troca o frete sem nova consulta, respeita a modalidade de cada preço e descarta valores antigos",async()=>{
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const root=createRoot(document.createElement("div"));
  let quotes!:ReturnType<typeof useMeetingQuotes>;
  const treeCategory={categoryId:"MLB278112",categoryName:"Pijamas",categoryPath:[],domainId:"",domainName:""};
  function Tester({free,price}:{free:boolean;price:string}){
    quotes=useMeetingQuotes({...emptyScenario,price},[{title:"Outro anúncio",price:"79"}],{...defaultListing,treeCategory,free});
    return null;
  }
  const post=vi.fn(async (_path:string,init:RequestInit)=>{
    const {price,compareShipping}=JSON.parse(String(init.body));
    expect(compareShipping).toBe(true);
    return Response.json({
      free:{free:true,freight:13.85,required:price>=79},
      standard:price>=79 ? null : {free:false,freight:6.95,byMeli:true}
    });
  });
  vi.stubGlobal("fetch",post);
  const show=(free:boolean,price:string)=>act(async()=>root.render(React.createElement(Tester,{free,price})));
  try {
    await show(true,"45");
    await act(async()=>vi.advanceTimersByTimeAsync(550));
    expect(quotes.rows[45].freight).toBe(13.85);
    await show(false,"45");
    expect(quotes.rows[45]).toMatchObject({freight:6.95,free:false,byMeli:true});
    expect(quotes.rows[79]).toMatchObject({freight:13.85,free:true,required:true});
    await act(async()=>vi.advanceTimersByTimeAsync(550));
    expect(post).toHaveBeenCalledTimes(2);
    await show(false,"46");
    expect(quotes.rows).toEqual({});
  } finally {await act(async()=>root.unmount());}
});

test("adicionar uma referência consulta somente o preço que falta", async()=>{
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const root=createRoot(document.createElement("div"));
  const treeCategory={categoryId:"MLB278112",categoryName:"Pijamas",categoryPath:[],domainId:null,domainName:null};
  function Tester({extra}:{extra:boolean}){
    useMeetingQuotes({...emptyScenario,price:"45"},extra?[{title:"Outro",price:"39,90"}]:[],{...defaultListing,treeCategory});
    return null;
  }
  const seen:number[]=[];
  vi.stubGlobal("fetch",async (_path:string,init:RequestInit)=>{
    seen.push(JSON.parse(String(init.body)).price);
    return Response.json({free:{free:true,freight:13.85},standard:{free:false,freight:6.95}});
  });
  try{
    for(const extra of [false,true]){
      await act(async()=>root.render(React.createElement(Tester,{extra})));
      await act(async()=>vi.advanceTimersByTimeAsync(550));
    }
    expect(seen).toEqual([45,39.9]);
  }finally{await act(async()=>root.unmount());}
});

test("a cotação de um concorrente que não responde libera a fila e permite nova tentativa na mesma tela", async()=>{
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const root=createRoot(document.createElement("div"));
  const treeCategory={categoryId:"MLB31447",categoryName:"Camisetas",categoryPath:[],domainId:null,domainName:null};
  let quotes!:ReturnType<typeof useMeetingQuotes>;
  function Tester(){
    quotes=useMeetingQuotes({...emptyScenario,price:"34,90"},[{title:"Baby look",price:"29.90"}],{...defaultListing,treeCategory,free:false});
    return null;
  }
  let stalled=true;
  vi.stubGlobal("fetch",async (_path:string,init:RequestInit)=>{
    const price=JSON.parse(String(init.body)).price;
    if(price===29.9 && stalled) return new Promise((_,reject)=>{
      init.signal!.addEventListener("abort",()=>reject(init.signal!.reason),{once:true});
    });
    return Response.json({free:{free:true,freight:13.85},standard:{free:false,freight:6.95}});
  });
  try {
    await act(async()=>root.render(React.createElement(Tester)));
    await act(async()=>vi.advanceTimersByTimeAsync(30000));
    expect(quotes.rows[34.9].freight).toBe(6.95);
    expect(quotes.failed).toBe(true);
    expect(quotes.rows[29.9]).toBeUndefined();
    stalled=false;
    await act(async()=>quotes.retry());
    await act(async()=>vi.advanceTimersByTimeAsync(550));
    expect(quotes.rows[29.9].freight).toBe(6.95);
    expect(quotes.failed).toBe(false);
  } finally {await act(async()=>root.unmount());}
});
