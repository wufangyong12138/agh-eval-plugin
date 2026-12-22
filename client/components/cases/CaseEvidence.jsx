import { Button } from '../shared/Button.jsx';
import { ModelOutput } from '../shared/ModelOutput.jsx';
import React from 'react'
import {useI18n,formatCaseReason} from '../../lib/i18n.js'
import {copyText} from '../../lib/exports.js'
import {statusBadgeClass,fmtMs} from '../../lib/stats.js'
import {Icon} from '../icons/Icon.js'
import {CodeExecViewer} from './CodeExecViewer.jsx'

const show=value=>value==null||value===''?'—':typeof value==='string'?value:JSON.stringify(value)

export function CaseEvidence({row,trace,paired}){
  const {isEn,t,locale}=useI18n()
  const label=(en,cn)=>isEn?en:cn
  const [copied,setCopied]=React.useState('')
  const copyTimer=React.useRef(null)
  React.useEffect(()=>()=>{if(copyTimer.current)clearTimeout(copyTimer.current)},[])
  const grade={verdict:row.verdict,score:row.score,grader:row.caseGraderType??'default',extractedValue:row.extractedValue??null,reason:row.reason}
  const evidence=trace?{traceRefId:row.traceRefId,level:trace.verificationLevel,observedModel:trace.observedModel,weightMatch:trace.weightMatch,traceparent:trace.traceparent}:null
  const raw=JSON.stringify({grade,trace:evidence},null,2)
  const verdict=row.verdict==='pass'?t('cases.verdictPass'):row.verdict==='fail'?t('cases.verdictFail'):row.verdict==='error'?t('cases.verdictError'):show(row.verdict)
  const evObj=row.extractedValue&&typeof row.extractedValue==='object'?row.extractedValue:null
  const isCodeCase=row.caseGraderType==='code_exec'||Boolean(evObj?.language)
  const extractedDisplay=isCodeCase&&evObj
    ? `${evObj.language==='python'?'Python':evObj.language==='javascript'?'JavaScript':evObj.language||'code'} · ${evObj.timedOut?t('codeViewer.timedOut'):typeof evObj.exitCode==='number'?(evObj.exitCode===0?t('codeViewer.exitPass'):t('codeViewer.exitFail',{code:evObj.exitCode})):verdict}`
    : show(grade.extractedValue)
  return <section className="ev-evidence">
    <div className="ev-evid-head">
      <h3 className="ev-card-title"><Icon name="list-checks"/>{t('drawer.gradeRecord')}</h3>
      <span className={'ev-badge '+statusBadgeClass(row.verdict)}>{verdict}</span>
      {row.latencyMs!=null&&<span className="ev-evid-meta"><Icon name="timer" size={14}/>{fmtMs(row.latencyMs)}</span>}
    </div>
    <div className="ev-evid-box">
      <dl className="ev-evid-stats">
        <div><dt>{label('Score','得分')}</dt><dd>{show(row.score)}</dd></div>
        <div><dt>{label('Grader','评分器')}</dt><dd>{grade.grader}</dd></div>
        <div><dt>{label('Extracted answer','提取的答案')}</dt><dd>{extractedDisplay}</dd></div>
      </dl>
      {row.reason&&<p>{formatCaseReason(row.reason,locale)}</p>}
    </div>
    {isCodeCase&&<CodeExecViewer row={row}/>}
    {!paired&&<><h3 className="ev-card-title"><Icon name="message-square-text"/>{t('modelOutput.sectionHeading')}</h3>
      <ModelOutput text={row.responsePreview} truncated={Boolean(row.truncationFlag)} emptyLabel={t('common.emptyResponse')}/></>}
    <div className="ev-evid-head"><h3 className="ev-card-title"><Icon name="workflow"/>{t('drawer.traceAudit')}</h3>
      <span className="ev-badge info">OpenTelemetry</span></div>
    {trace?<dl className="ev-evid-trace">
      {[[label('Trace reference','追踪引用'),row.traceRefId],[label('Verification','验证级别'),trace.verificationLevel],[label('Observed model','实际模型'),trace.observedModel],[label('Weight match','权重匹配'),trace.weightMatch],['traceparent',trace.traceparent]].map(([key,val])=>
        <div key={key}><dt>{key}</dt><dd>{show(val)}</dd></div>)}
      </dl>:<p role="status">{trace===undefined?label('Loading trace…','正在加载追踪…'):t('drawer.noTrace')}</p>}
    <details><summary>{label('Raw grading and trace JSON','评分与追踪 JSON')}</summary><pre className="ev-pre">{raw}</pre>
      <Button icon={copied===t('common.copied')?'check':'copy'} size="sm" onClick={async()=>{
        const ok=await copyText(raw)
        setCopied(ok?t('common.copied'):label('Select the text above to copy','请选择上方文本复制'))
        if(copyTimer.current)clearTimeout(copyTimer.current)
        if(ok)copyTimer.current=setTimeout(()=>setCopied(''),1600)
      }}>{copied||label('Copy JSON','复制 JSON')}</Button>
    </details>
  </section>
}
