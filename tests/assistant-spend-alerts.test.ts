import {expect,it} from 'vitest';
import {deriveSpendAlerts} from '@/lib/assistant/spend-alerts';
const project={id:'p',name:'Projeto',costUsd:0,heldUsd:0,limitUsd:5,paused:false,uncertain:0,overrun:0,failed:0,limited:0,staleRunning:0};
it('warns at 80 percent and replaces warning at the limit, without treating holds as bills',()=>{
 expect(deriveSpendAlerts({globalPaused:false,projects:[{...project,costUsd:3,heldUsd:0.999}]})).toEqual([]);
 const warning=deriveSpendAlerts({globalPaused:false,projects:[{...project,costUsd:3,heldUsd:1}]});
 expect(warning.map(a=>a.kind)).toEqual(['budget-warning']);expect(warning[0].detail).toContain('Reservas não são faturamento');
 expect(deriveSpendAlerts({globalPaused:false,projects:[{...project,costUsd:3,heldUsd:2}]}).map(a=>a.kind)).toEqual(['budget-limit']);
});
it('derives distinct accounting, overrun, execution and pause notices with complete aggregate counts',()=>{
 const alerts=deriveSpendAlerts({globalPaused:false,projects:[{...project,uncertain:101,overrun:2,failed:205,limited:4,staleRunning:1,paused:true}]});
 expect(alerts.map(a=>a.kind)).toEqual(['accounting','overrun','paused','failed','limited','stale-running']);
 expect(new Set(alerts.map(a=>a.id)).size).toBe(alerts.length);
 expect(alerts.find(a=>a.kind==='failed')?.detail).toContain('205');
 expect(deriveSpendAlerts({globalPaused:true,projects:[{...project,paused:true}]}).map(a=>a.id)).toEqual(['global:paused']);
});
it('uses each supplied effective project limit and does not flag normal active reservations as accounting failures',()=>{
 const alerts=deriveSpendAlerts({globalPaused:false,projects:[{...project,limitUsd:10,heldUsd:4},{...project,id:'override',limitUsd:4,heldUsd:4}]});
 expect(alerts.map(a=>a.id)).toEqual(['override:budget-limit']);
});
