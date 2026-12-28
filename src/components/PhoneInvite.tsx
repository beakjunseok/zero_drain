import {useMemo} from 'react';
import qrcode from 'qrcode-generator';

/** 노트북에 띄우는 QR과 번호. 휴대폰으로 찍으면 이 노트북으로 영상을 보내는 화면이 열린다. */
export function PhoneInvite({code, ready, message}: {code: string; ready: boolean; message: string | null}) {
  const address = `${window.location.origin}${window.location.pathname}#camera-${code}`;
  const picture = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(address);
    qr.make();
    return qr.createDataURL(6, 12);
  }, [address]);
  return (
    <div className="rounded-2xl border-2 border-[#111827] bg-white p-5 text-center space-y-3">
      <h3 className="text-base font-extrabold">휴대폰으로 QR을 찍으세요</h3>
      <img src={picture} alt={`휴대폰 카메라 연결 QR, 번호 ${code}`} className={`mx-auto w-56 max-w-full ${ready ? '' : 'opacity-30'}`} />
      <p className="text-xs font-bold text-slate-700">연결 번호 <span className="text-base font-extrabold tabular-nums text-[#111827]">{code}</span></p>
      <p role="status" className="text-xs font-semibold text-slate-600">{message ?? (ready ? '휴대폰에서 "노트북에 영상 보내기"를 누르면 여기에 휴대폰 화면이 나와요.' : '연결 준비 중...')}</p>
    </div>
  );
}
