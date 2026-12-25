import { expect, test } from "vitest"
import { blankSale, evaluateSale, type Sale } from "../lib/sales-viability"

const sale = {...blankSale,month:"2026-12",ncm:"12345678",uf:"SP",destination:"SP",confirmed:true,
  reference:"teste",price:"150",cost:"100",state:"18",credit:"0",quarter:"500000",commission:"14"}
const simulate = (changes: Partial<Sale> = {}) => evaluateSale({...sale,...changes}).result!

test("exclui ICMS destacado e separa as bases federais", () => {
  const result = simulate()
  expect(result).toMatchObject({base:123,debit:27,tax:34.9095,floor:159.43,target:189.66})
  expect(result.breakdown.map(item=>item.value)).toEqual([0.7995,3.69,1.8,0,1.62])
})
test("crédito não reduz federais nem altera a base do PIS", () => {
  expect(simulate({credit:"50"})).toMatchObject({base:123,used:27,tax:7.9095})
  expect(simulate({credit:"18"})).toMatchObject({used:18,tax:16.9095})
})
test("rateia adicional trimestral apenas acima do limite", () => {
  expect(simulate({quarter:"750000"}).tax).toBe(34.9095)
  expect(simulate({quarter:"1000000"}).tax).toBe(35.2095)
  expect(simulate({quarter:"1250000"}).tax).toBe(35.3895)
})
test.each([{quarter:"1250000,01"},{quarter:"149"},{month:"2027-01"},{destination:"RJ"},
  {confirmed:false},{reference:" "},{ncm:"123"},{price:"1.200,00"},{credit:"101"},{state:""}])(
  "bloqueia cenário incompleto ou incompatível %j", changes => {
    expect(evaluateSale({...sale,...changes}).result).toBeUndefined()
  })
test("preserva comparação manual e detecta meta inviável", () => {
  expect(simulate({mode:"manual",federal:"5,93"})).toMatchObject({floor:161.11,target:192.05})
  expect(simulate({goal:"80"}).target).toBeNull()
})
test("preços mínimos são suficientes e um centavo abaixo falha", () => {
  for (const credit of ["0","18","30","50"]) for (const quarter of ["500000","925678,99"]) {
    const result = simulate({credit,quarter})
    for (const [value,goal] of [[result.floor!,0],[result.target!,10]]) {
      const margin = (price:number) => simulate({credit,quarter,price:price.toFixed(2)}).margin
      expect(margin(value)).toBeGreaterThanOrEqual(goal)
      expect(margin(value-0.01)).toBeLessThan(goal)
    }
  }
})
