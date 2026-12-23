import { baseControl, liveBasePlans, modes, validEdit, type PlanControl } from '../lib/plan-controls';
import type { Env } from './env';
type Row={plan_id:string;amount_minor:number;payment_mode:PlanControl['mode'];revision:number};
export async function readPlanControls(env:Env):Promise<PlanControl[]> {
 const result=await env.DB.prepare('SELECT plan_id,amount_minor,payment_mode,revision FROM plan_controls').all<Row>();
 if(!result.success)throw Error('Plan catalog unavailable');
 const rows=new Map(result.results.map(r=>[r.plan_id,r]));
 return liveBasePlans.map(p=>{const r=rows.get(p.id);if(!r)return baseControl(p);if(!modes.includes(r.payment_mode as typeof modes[number])||!validEdit({amountMinor:r.amount_minor,mode:r.payment_mode,revision:r.revision}))throw Error('Invalid plan catalog');return {planId:p.id,amountMinor:r.amount_minor,mode:r.payment_mode,revision:r.revision};});
}
export async function readPlanControl(env:Env,id:string){return (await readPlanControls(env)).find(p=>p.planId===id);}
export async function editPlanControl(env:Env,id:string,input:unknown):Promise<'updated'|'invalid'|'conflict'> {
 if(!liveBasePlans.some(p=>p.id===id)||!validEdit(input))return 'invalid';
 const current=await readPlanControl(env,id);if(!current||current.revision!==input.revision)return 'conflict';
 const result=await env.DB.prepare(`INSERT INTO plan_controls(plan_id,amount_minor,payment_mode,revision) VALUES (?,?,?,1) ON CONFLICT(plan_id) DO UPDATE SET amount_minor=excluded.amount_minor,payment_mode=excluded.payment_mode,revision=plan_controls.revision+1,updated_at=datetime('now') WHERE plan_controls.revision=?`).bind(id,input.amountMinor,input.mode,input.revision).run();
 return result.success&&result.meta?.changes===1?'updated':'conflict';
}
