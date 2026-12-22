// Keep snapshots, case sets, trial counts and full/smoke populations separate.
// Use the latest eligible observation, including paired baselines.
export function eligible(r) {
  return !!(r.runId && r.benchmarkVersionId && r.totalCases>0 && r.candidateTargetId &&
    ['completed','completed_with_failures'].includes(r.status) &&
    (!r.rerunMode || r.rerunMode==='all') && Number.isFinite(r.overallScore))
}
export function groupReports(runs, targets, smoke) {
  const models=new Map(), groups=new Map()
  const labels=new Map(targets.map(t=>[t.targetId,t.displayName||t.targetId]))
  const recent=runs.filter(r=>eligible(r) && (r.runType==='smoke')===smoke)
    .sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt))
  for(const r of recent){
    const version=r.benchmarkVersionId
    const name=r.benchmarkId||version
    const n=r.totalCases,trials=r.trialsPerCase||1
    const key=JSON.stringify([version,r.caseIdsDigest || r.runId,n,trials])
    if(!groups.has(key))groups.set(key,{key,name,version,n,trials,rows:new Map()})
    const g=groups.get(key)
    function add(id,role,score,passed){
      if(!id||g.rows.has(id)||!Number.isFinite(score)||score<0||score>1)return
      const model={id,name:labels.get(id)||id}
      models.set(id,model)
      g.rows.set(id,{...model,role,score,passed,n,runId:r.runId,date:r.createdAt})
    }
    add(r.candidateTargetId,'candidate',r.overallScore,r.passedCases)
    if((r.baselineTotalCases??n)===n)add(r.baselineTargetId,'baseline',r.baselineOverallScore,r.baselinePassedCases)
  }
  const suites=[...groups.values()].filter(s=>s.rows.size)
  return {suites,models:[...models.values()]}
}

// At most one common snapshot per benchmark so a heavily repeated test
// does not receive extra weight. Groups are in reverse chronological order.
export function commonSuites(suites,models) {
  const chosen=new Map()
  for(const s of suites)if(!chosen.has(s.name)&&models.length&&models.every(m=>s.rows.has(m.id)))chosen.set(s.name,s)
  return [...chosen.values()]
}
export const finite=Number.isFinite
export const mean=values=>values.length&&values.every(finite)?values.reduce((a,b)=>a+b,0)/values.length:null
export function performanceOf(stats) {
  const pos=n=>finite(n)&&n>0?n:null
  return {
    latency:pos(stats?.latencyMs?.p50),
    p95:pos(stats?.latencyMs?.p95),
    cost:pos(stats?.totalCostMicroUsd)&&stats.totalCases>0?stats.totalCostMicroUsd/(1000*stats.totalCases):null,
  }
}
export function summarize(models,suites,details,metric) {
  if(!suites.length)return []
  const data=models.filter(m=>suites.every(s=>s.rows.has(m.id))).map(model=>{
    const cells=suites.map(s=>{
      const cell=s.rows.get(model.id)
      const detail=details.get(cell.runId)?.[cell.role]
      return {...cell,...detail}
    })
    const avg=key=>mean(cells.map(c=>c[key]))
    return {...model,cells,score:avg('score'),latency:avg('latency'),p95:avg('p95'),cost:avg('cost'),n:cells.reduce((n,c)=>n+c.n,0)}
  })
  return data.sort((a,b)=>{
    const order=metric==='score'?-1:1
    if(!finite(a[metric])||!finite(b[metric]))return Number(finite(b[metric]))-Number(finite(a[metric]))||b.score-a.score
    return order*(a[metric]-b[metric])||b.score-a.score||a.name.localeCompare(b.name)
  })
}
export function frontier(models, x) {
  const sorted=models.filter(m=>finite(m[x])).sort((a,b)=>a[x]-b[x]||b.score-a.score)
  const line=[]
  for(const m of sorted)if(!line.length||m.score>line[line.length-1].score)line.push(m)
  return line
}

