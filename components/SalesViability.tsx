"use client"

import { useState } from "react"
import { blankSale, evaluateSale, states, type Sale } from "@/lib/sales-viability"

const labels = {
  name:"Produto ou cenário", month:"Competência", ncm:"NCM", uf:"Origem", destination:"Destino",
  quarter:"Receita da empresa no trimestre (R$)", reference:"Parecer ou documento fiscal de referência",
  price:"Preço de mercado (R$)", cost:"Compra bruta (R$)", federal:"Federais efetivos (%)",
  state:"ICMS destacado (%)", credit:"Crédito de ICMS utilizável (R$)", commission:"Comissão (%)",
  ads:"Publicidade (%)", fee:"Tarifa fixa (R$)", freight:"Frete do vendedor (R$)",
  other:"Outros custos unitários (R$)", goal:"Margem desejada (%)"
}
const money = (value: number | null) => value === null ? "Fora do cenário" :
  value.toLocaleString("pt-BR", {style:"currency", currency:"BRL"})
const percent = (value: number) => value.toFixed(3).replace(".", ",")+"%"
const style = "mt-1 block w-full rounded-lg border bg-transparent p-2 text-sm"

export function SalesViability() {
  const [rows,setRows] = useState<Sale[]>([{...blankSale}])
  return <details className="mb-6 rounded-xl border p-4 text-sm" style={{borderColor:"var(--line)",color:"var(--ink)"}}>
    <summary className="cursor-pointer font-semibold">Simular impostos e margem antes de fechar o projeto</summary>
    <p className="my-3">Estimativa por unidade, sem gravação. A contribuição precisa cobrir despesas fixas e o projeto. Informe o custo antes dos créditos e as tarifas reais do canal.</p>
    {rows.map((row,i) => {
      const auto = row.mode === "presumido"
      const {error,result} = evaluateSale(row)
      function update(key: keyof Sale, value: string | boolean) {
        setRows(previous => previous.map((item,index) => {
          if (index !== i) return item
          if (key === "mode") return {...item,mode:String(value),state:"",credit:"",federal:"",confirmed:false,reference:""}
          const confirmed = key === "confirmed" ? Boolean(value) :
            ["ads","commission","freight","fee","other","goal"].includes(key) && item.confirmed
          return {...item,[key]:value,confirmed}
        }))
      }
      function field(key: keyof typeof labels) {
        return <label key={key} className="text-xs">{labels[key]}
          {key === "uf" || key === "destination" ?
            <select className={style} value={row[key]} onChange={e => update(key,e.target.value)}>
              <option value="">Selecione</option>{states.map(s => <option key={s}>{s}</option>)}
            </select> :
            <input className={style} type={key === "month" ? "month" : "text"}
              inputMode={["name","reference","month"].includes(key) ? "text" : "decimal"}
              value={row[key]} onChange={e => update(key,e.target.value)} />}
        </label>
      }
      return <section key={i} className="mt-4 space-y-4 border-t py-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {field("name")}
          <label className="text-xs">Método fiscal
            <select className={style} value={row.mode} onChange={e => update("mode",e.target.value)}>
              <option value="presumido">Lucro Presumido · revenda interna em 2026</option>
              <option value="manual">Cenário manual · sem validação fiscal</option>
            </select>
          </label>
        </div>
        {auto ? <>
          <div className="grid gap-3 sm:grid-cols-3">
            {field("month")}{field("ncm")}{field("uf")}{field("destination")}{field("quarter")}{field("reference")}
          </div>
          <p>Use a receita tributável projetada do trimestre completo, incluindo a venda. O sistema confere o formato do NCM. Consulte o contador para confirmar a classificação, a alíquota e o direito ao crédito.</p>
        </> : <p>Use somente para testar percentuais sobre o preço cheio. Informe crédito zero se já descontado. Outros tributos e regimes especiais ficam fora da simulação.</p>}
        <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {field("price")}{field("cost")}{!auto && field("federal")}{field("state")}{field("credit")}
          {field("commission")}{field("ads")}{field("fee")}{field("freight")}{field("other")}{field("goal")}
        </div>
        {auto && <label className="flex items-start gap-2">
          <input className="mt-1" type="checkbox" checked={row.confirmed} onChange={e => update("confirmed",e.target.checked)} />
          Confirmei com a contabilidade que a empresa só tem revenda comum no Lucro Presumido, sem outras receitas ou ajustes, com PIS/Cofins cumulativos ordinários e dispensa de recolhimento de IBS/CBS em 2026. ICMS sobre o preço integral e crédito documentado. Sem ST, FCP, DIFAL, IPI, monofásico, benefícios ou regimes especiais.
        </label>}
        <div aria-live="polite" className="space-y-3 rounded-lg bg-panel-inset p-3">
          {result ? <>
            <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {Object.entries({
                [auto ? "Estimativa" : "Hipótese manual"]:result.status,
                "Impostos estimados":money(result.tax)+" · "+percent(result.rate),
                "Contribuição":money(result.contribution)+" · "+percent(result.margin),
                "Preço de equilíbrio":money(result.floor),
                "Preço para a meta":money(result.target)
              }).map(([title,value]) => <div key={title}><dt className="text-xs">{title}</dt><dd className="font-semibold">{value}</dd></div>)}
            </dl>
            <details>
              <summary className="cursor-pointer">Memória de cálculo</summary>
              <p>ICMS de saída {money(result.debit)} menos crédito aplicado de {money(result.used)}. Eventual saldo excedente fica fora desta venda.</p>
              {auto && <p>Base de PIS e Cofins de {money(result.base)} após excluir o ICMS destacado. PIS de 0,65% e Cofins de 3%. IRPJ de 15% sobre 8% da receita e CSLL de 9% sobre 12%. Adicional de 10% sobre a parcela da base trimestral de IRPJ acima de R$ 60 mil, rateado pela receita.</p>}
              {result.breakdown.map(item => <div key={item.title}>{item.title} {money(item.value)}</div>)}
              <p>O total usa valores sem arredondamento intermediário. Os preços mínimos mantêm receita trimestral, percentuais e tarifas constantes. Fora do cenário indica que a meta é inviável ou excede o limite simulado.</p>
            </details>
          </> : error}
        </div>
        <button type="button" className="mr-5 underline" onClick={() => setRows([...rows,{...row,name:row.name+" (cópia)",confirmed:false,reference:""}])}>Duplicar para comparar</button>
        {rows.length > 1 && <button type="button" onClick={() => setRows(rows.filter((_,index) => index !== i))}>Remover</button>}
      </section>
    })}
  </details>
}
