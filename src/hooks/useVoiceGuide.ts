import {useCallback, useEffect, useRef, useState} from 'react';

/** 앞말을 멈춘 직후에 바로 말하면 크롬이 새 말을 빠뜨릴 때가 있어 잠깐 쉰다. */
const RESTART_DELAY_MS = 80;
const isSupported = 'speechSynthesis' in window;

/** 인터넷 없이도 되는 기기 안의 한국어 음성을 먼저 고른다. */
function findKoreanVoice(): SpeechSynthesisVoice | undefined {
  const korean = window.speechSynthesis.getVoices().filter(voice => voice.lang.toLowerCase().startsWith('ko'));
  return korean.find(voice => voice.localService) ?? korean[0];
}

/** 브라우저 음성으로 안내한다. 새 안내가 오면 앞말을 멈추고 새 말만 한다. */
export function useVoiceGuide() {
  const [enabled, setEnabled] = useState(isSupported);
  const [hasVoice, setHasVoice] = useState(true);
  const timer = useRef<number | undefined>(undefined);

  const say = useCallback((text: string) => {
    if (!isSupported) return;
    window.clearTimeout(timer.current);
    window.speechSynthesis.cancel();
    timer.current = window.setTimeout(() => {
      const utterance = new SpeechSynthesisUtterance(text);
      const voice = findKoreanVoice();
      utterance.lang = 'ko-KR';
      if (voice) utterance.voice = voice;
      setHasVoice(!!voice);
      window.speechSynthesis.speak(utterance);
    }, RESTART_DELAY_MS);
  }, []);

  const speak = useCallback((text: string) => { if (enabled) say(text); }, [enabled, say]);

  const toggle = useCallback(() => {
    if (enabled) { window.clearTimeout(timer.current); window.speechSynthesis.cancel(); } else say('음성 안내를 켰습니다.');
    setEnabled(!enabled);
  }, [enabled, say]);

  useEffect(() => () => { window.clearTimeout(timer.current); if (isSupported) window.speechSynthesis.cancel(); }, []);

  return {enabled, isSupported, hasVoice, speak, toggle};
}
