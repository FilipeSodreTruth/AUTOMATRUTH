/** Derived admin notices; reservations are commitments, never billed spending. */
export type SpendAlertKind = 'budget-warning'|'budget-limit'|'accounting'|'overrun'|'paused'|'failed'|'limited'|'stale-running';
export type SpendAlert = {id:string;projectId:string|null;projectName:string;kind:SpendAlertKind;severity:'warning'|'critical';title:string;detail:string;action:string};
type Project = {id:string;name:string;costUsd:number;heldUsd:number;limitUsd:number;paused:boolean;uncertain:number;overrun:number;failed:number;limited:number;staleRunning:number};
export function deriveSpendAlerts(input:{globalPaused:boolean;projects:Project[]}):SpendAlert[]{
 const alerts:SpendAlert[]=[];
 if(input.globalPaused)alerts.push({id:'global:paused',projectId:null,projectName:'Todos os projetos',kind:'paused',severity:'critical',title:'Assistente pausado globalmente',detail:'Novas chamadas estão bloqueadas pela configuração atual.',action:'Revise a pausa em Limites aplicados pelo servidor.'});
 for(const p of input.projects){
  const add=(kind:SpendAlertKind,severity:SpendAlert['severity'],title:string,detail:string,action:string)=>alerts.push({id:`${p.id}:${kind}`,projectId:p.id,projectName:p.name,kind,severity,title,detail,action});
  const committed=p.costUsd+p.heldUsd;
  if(committed>=p.limitUsd)add('budget-limit','critical','Teto diário comprometido','O custo confirmado somado às reservas alcançou o teto aplicado. Reservas não são faturamento.','Confira os custos e reservas antes de ajustar o teto.');
  else if(committed>=p.limitUsd*0.8)add('budget-warning','warning','Orçamento diário perto do teto','O custo confirmado somado às reservas alcançou 80% do teto aplicado. Reservas não são faturamento.','Acompanhe os custos e reservas deste projeto.');
  if(p.uncertain)add('accounting','critical','Contabilidade requer conferência',`${p.uncertain} chamada(s) com custo indeterminado ou reserva pendente há pelo menos 15 minutos.`,'Confira as chamadas e o custo no provedor antes de liberar reservas.');
  if(p.overrun)add('overrun','critical','Custo excedeu a reserva',`${p.overrun} chamada(s) com excesso registrado.`,'Confira o custo confirmado e a pausa do projeto.');
  if(p.paused&&!input.globalPaused)add('paused','critical','Projeto pausado','Novas chamadas estão bloqueadas pela configuração atual.','Revise custos e contabilidade antes de remover a pausa nos limites.');
  if(p.failed)add('failed','warning','Execuções com falha',`${p.failed} execução(ões) com falha na janela consultada.`,'Confira os resultados e motivos nas execuções abaixo.');
  if(p.limited)add('limited','warning','Execuções interrompidas por limite',`${p.limited} execução(ões) limitadas na janela consultada.`,'Confira o motivo e os limites aplicados antes de tentar novamente.');
  if(p.staleRunning)add('stale-running','warning','Execuções em andamento há mais tempo',`${p.staleRunning} execução(ões) sem término há pelo menos 15 minutos.`,'Confira as execuções e reservas antes de repetir a solicitação.');
 }
 return alerts;
}
