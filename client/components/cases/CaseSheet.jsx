import React from 'react'
export function CaseSheet({children,onClose,caseId}){
 const ref=React.useRef(null)
 React.useEffect(()=>{
   const panel=ref.current
   const parent=panel.closest('.agh-eval-studio').parentElement
   function fit(){
     const box=parent.getBoundingClientRect()
     panel.style.setProperty('--panel-width',Math.min(box.width,780)+'px')
     panel.style.right=Math.max(0,innerWidth-box.right)+'px'
     panel.style.top=Math.max(0,box.top)+'px'
     panel.style.height=Math.min(box.height,innerHeight)+'px'
   }
   fit()
   const watcher=new ResizeObserver(fit)
   watcher.observe(parent)
   window.addEventListener('resize',fit)
   panel.showModal()
   return ()=>{watcher.disconnect();window.removeEventListener('resize',fit);panel.close()}
 },[])
 React.useEffect(()=>{ref.current.scrollTop=0},[caseId])
 return <dialog ref={ref} aria-label={caseId} className="ev-drawer" onCancel={onClose}
 onClick={e=>{
   if(e.target!==ref.current)return
   const r=e.currentTarget.getBoundingClientRect()
   if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose()
 }}>{children}</dialog>
}
