// Lucide icons. See client/NOTICE.txt.
import React from 'react'
import { iconPaths as shapes } from './iconPaths.js'

export function Icon({name,size=16,className='',...props}){
  return React.createElement('svg',{'aria-hidden':true,className:'ev-icon '+className,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round',width:size,height:size,...props},
    (shapes[name]||shapes.box).map(([tag,attrs],key)=>React.createElement(tag,{...attrs,key})))
}
