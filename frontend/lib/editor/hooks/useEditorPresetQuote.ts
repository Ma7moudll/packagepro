'use client'
import {useEffect, useState} from 'react'
import {useDesignStore} from '../state/store'
import {editorRequiresQuote} from '../quote-policy'
import {PresetQuoteRequired} from '../preset-catalog-quote'
import {requestEditorPriceQuote, type EditorPriceQuote} from '../catalog-quote'
import type {DesignCoreState} from '../state/types'

export type {EditorPriceQuote} from '../catalog-quote'

/** The editor surface's price resolution lives in the
 *  framework-free catalog-quote module (two stages: the strict
 *  preset bridge, then the real pricing path — Q2); this is the
 *  long-standing entry point the surfaces call. */
export async function requestEditorPresetQuote(core:DesignCoreState,quantity:number):Promise<EditorPriceQuote>{
 return requestEditorPriceQuote(core,quantity)
}
export function useEditorPresetQuote(quantityOverride?:number){
 const core=useDesignStore(s=>s.history.present)
 const quantity=quantityOverride??core.model.quantity
 const [retryCount,setRetryCount]=useState(0)
 const blocked=editorRequiresQuote(core)
 const key=JSON.stringify({model:core.model,product:core.product,config:core.productConfig,blocked,quantity,retryCount})
 const [result,setResult]=useState<{key:string;quote:EditorPriceQuote|null;status:'ready'|'unpriced'|'error';error?:string}|null>(null)
 useEffect(()=>{
  let cancelled=false
  if(blocked){setResult({key,quote:null,status:'unpriced'});return}
  const timer=setTimeout(()=>{
   requestEditorPresetQuote(core,quantity).then(quote=>{if(!cancelled)setResult({key,quote,status:'ready'})})
    .catch(error=>{if(!cancelled)setResult({key,quote:null,status:error instanceof PresetQuoteRequired?'unpriced':'error',error:error.message})})
  },250)
  return()=>{cancelled=true;clearTimeout(timer)}
 },[key]) // The key deliberately excludes selection/camera/artwork-only changes.
 const current=result?.key===key?result:null
 return {core,key,quote:current?.quote??null,status:blocked?'unpriced' as const:current?.status??'loading' as const,error:current?.error,retry:()=>setRetryCount(n=>n+1)}
}
