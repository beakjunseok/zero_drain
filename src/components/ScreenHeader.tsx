import {ArrowLeft} from 'lucide-react';

export function ScreenHeader({title, onBack}: {title: string; onBack: () => void}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <button type="button" onClick={onBack} aria-label="시작 화면으로 돌아가기" className="min-w-[44px] min-h-[44px] rounded-xl border-2 border-[#111827] bg-white hover:bg-slate-100 flex items-center justify-center transition cursor-pointer">
        <ArrowLeft className="w-4 h-4 text-[#111827]" />
      </button>
      <h2 className="text-base font-extrabold text-[#111827]">{title}</h2>
      <span className="w-[44px]" aria-hidden="true" />
    </div>
  );
}
