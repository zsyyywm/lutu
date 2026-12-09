import {useState} from 'react';
import {CheckCircle2} from 'lucide-react';
import {getTripMemory,setTripCompleted} from '../utils/tripMemories.js';

export interface TripCompletionFeedback {
  onMemoryUpdated?:()=>void;
  onNotify?:(message:string,tone?:'info'|'success'|'error')=>void;
}
export function TripCompletionButton({tripId,title,onMemoryUpdated,onNotify}:{tripId:string;title:string}&TripCompletionFeedback){
  const [saving,setSaving]=useState(false);
  const [saveError,setSaveError]=useState<string|null>(null);
  const [,setRevision]=useState(0);
  let completed=false,readError:string|null=null;
  try{completed=Boolean(getTripMemory(tripId).summary?.completed);}
  catch(error){readError=error instanceof Error?error.message:'旅行记录尚未加载，请刷新后重试';}
  return <div className="shrink-0 space-y-1">
    <button type="button" aria-label={`${completed?'取消':'标记'}行程已打卡：${title}`} aria-pressed={completed}
      disabled={saving||Boolean(readError)} title={readError??(completed?'点击取消整程打卡':'标记整程打卡，点亮行程中的城市')}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs font-medium cursor-pointer disabled:opacity-50 ${completed?'border-emerald-500/30 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300':'border-black/10 bg-white text-[#6E6E73] dark:bg-[#171B24] dark:border-white/15 dark:text-[#A1A1AA]'}`}
      onClick={async()=>{
        setSaving(true);setSaveError(null);
        try{await setTripCompleted(tripId,!completed);}
        catch(error){const message=error instanceof Error?error.message:'行程打卡保存失败';setSaveError(message);onNotify?.(message,'error');setSaving(false);return;}
        setSaving(false);setRevision(value=>value+1);
        onMemoryUpdated?.();onNotify?.(completed?'已取消行程打卡':'行程已打卡','success');
      }}>
      <CheckCircle2 className="w-3.5 h-3.5" />{saving?'保存中…':completed?'已打卡':'标记已打卡'}
    </button>
    {(saveError||readError)&&<p role="alert" className="max-w-52 text-xs text-red-600 dark:text-red-300">{saveError??readError}</p>}
  </div>;
}
