export const blankSale = {
  name: "", mode: "presumido", uf: "", destination: "", ncm: "", month: "",
  reference: "", confirmed: false, quarter: "", price: "", cost: "", federal: "",
  state: "", credit: "", commission: "", ads: "0", fee: "0", freight: "0", other: "0", goal: "10"
}
export type Sale = typeof blankSale
export const states = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ")

export function hundredths(raw: string) {
  if (!/^\d{1,9}([.,]\d{1,2})?$/.test(raw.trim())) return NaN
  const [whole, fraction = ""] = raw.trim().split(/[.,]/)
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"))
}

export function evaluateSale(row: Sale): ReturnType<typeof calculateSaleAmounts> {
  const auto = row.mode === "presumido"
  const quarter = hundredths(row.quarter)
  if (auto) {
    if (!/^2026-(0[1-9]|1[012])$/.test(row.month)) return {error:"A regra cobre apenas competências de 2026."}
    if (!states.includes(row.uf) || !states.includes(row.destination)) return {error:"Informe as duas UFs."}
    if (row.uf !== row.destination) return {error:"Operação interestadual exige revisão de ICMS, DIFAL e FCP."}
    if (!/^\d{8}$/.test(row.ncm) || row.ncm === "00000000") return {error:"Informe oito dígitos do NCM. A classificação precisa de conferência externa."}
    if (!(quarter > 0 && quarter <= 125000000)) return {error:"Informe a receita trimestral até R$ 1.250.000. Acima disso, revise as presunções com o contador."}
    if (!row.reference.trim() || !row.confirmed) return {error:"Registre a referência fiscal e confira todas as condições antes de simular."}
  } else if (row.mode !== "manual") return {error:"Selecione o método."}

  return calculateSaleAmounts(row,auto ? quarter : undefined)
}

// A pré-venda e a simulação documentada usam as mesmas bases fiscais.
// Valores da receita e do imposto são em centavos, inclusive nos rateios.
export type TaxShare = { revenueCents:number; taxCents:number }
export function calculateSaleAmounts(row:Sale & { extraRate?: string }, quarter=0, share?:TaxShare) {
  const auto = quarter !== 0
  if (auto && (!Number.isSafeInteger(quarter) || quarter < 1 || quarter > 125000000)) return {error:"Receita trimestral fora do escopo."}
  if (share && (!Number.isSafeInteger(share.revenueCents) || !Number.isSafeInteger(share.taxCents) ||
    share.revenueCents <= 0 || share.taxCents < 0 || share.taxCents > share.revenueCents)) return {error:"Rateio inválido."}
  const [price,cost,state,credit,commission,ads,fee,freight,other,goal,federal] =
    [row.price,row.cost,row.state,row.credit,row.commission,row.ads,row.fee,row.freight,row.other,row.goal,auto ? "0" : row.federal].map(hundredths)
  const extraRate = hundredths(row.extraRate ?? "0")
  if (![price,cost,state,credit,commission,ads,extraRate,fee,freight,other,goal,federal].every(Number.isSafeInteger))
    return {error:"Preencha os valores sem sinal ou separador de milhar, com até duas casas decimais."}
  if (!price || credit > cost || Math.max(state+federal,commission,ads,extraRate,goal)>10000)
    return {error:"Confira preço positivo, crédito até o custo bruto e percentuais até 100%."}
  if (auto && (!state || price > quarter)) return {error:"Informe ICMS positivo e receita trimestral que inclua a venda."}

  // Valores em centavos. Denominador comum para preservar a fração do adicional
  // trimestral e a exclusão do ICMS sem arredondar alíquotas intermediárias.
  const b = BigInt
  const q = b(auto ? quarter : share?.revenueCents ?? 1)
  const scale = b(100000000) * q
  const rate = (points: number) => b(points) * b(10000) * q
  const icms = rate(state)
  const rates: Record<string,bigint> = auto ? {
    "PIS": b(65 * (10000-state)) * q,
    "Cofins": b(300 * (10000-state)) * q,
    "IRPJ": rate(120),
    // 10% do excedente de 8% da receita sobre R$ 60 mil, rateado pela receita.
    "Adicional IRPJ": b(Math.max(0, quarter - 75000000)) * b(800000),
    "CSLL": rate(108)
  } : share ? {"Carga estimada": b(share.taxCents)*b(100000000)} : {"Federais informados": rate(federal)}
  const federalRate = Object.values(rates).reduce((sum,value) => sum+value,b(0))
  const fixed = b(cost+fee+freight+other)
  const channel = rate(commission+ads+extraRate)
  const debit = b(price)*icms
  const used = debit < b(credit)*scale ? debit : b(credit)*scale
  const tax = b(price)*federalRate + debit - used
  const balance = b(price)*(scale-channel) - fixed*scale - tax
  function reais(amount: bigint) {
    // Converte para exibição só depois de dividir em precisão inteira.
    const magnitude = amount < b(0) ? -amount : amount
    const units = (magnitude*b(1000000) + scale/b(2))/scale
    return Number(amount < b(0) ? -units : units)/1e8
  }
  const percentage = (amount: bigint) => reais(amount)*10000/price
  function minimum(target: number) {
    const available = scale-channel-federalRate-rate(target)
    if (available < icms || available <= b(0)) return null
    if (available === icms && fixed > b(credit)) return null
    const ceil = (n: bigint,d: bigint) => (n+d-b(1))/d
    const beforeCreditLimit = ceil(fixed*scale,available)
    const afterCreditLimit = available === icms ? b(0) : ceil((fixed-b(credit))*scale,available-icms)
    const cents = beforeCreditLimit > afterCreditLimit ? beforeCreditLimit : afterCreditLimit
    if (auto && cents > q || cents > b(99999999999)) return null
    return Math.max(1,Number(cents))/100
  }
  const ceiling = balance + b(cost)*scale - b(price)*rate(goal)
  return {result:{
    maxCost: ceiling < b(0) ? null : Number(ceiling/scale)/100,
    breakdown: Object.entries(rates).map(([title,r]) => ({title,value:reais(b(price)*r)})),
    debit:reais(debit), used:reais(used), base:reais(b(price)*scale-debit),
    tax:reais(tax), rate:percentage(tax), contribution:reais(balance),
    margin:percentage(balance), floor:minimum(0), target:minimum(goal),
    status: balance < b(0) ? "Prejuízo" : balance === b(0) ? "Equilíbrio" :
      balance >= b(price)*rate(goal) ? "Atinge a meta" : "Abaixo da meta"
  }}
}
