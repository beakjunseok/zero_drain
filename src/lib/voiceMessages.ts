import {nameOf, type Decision, type DriveState, type TripPlan} from './zeroDrain';

/** 받침에 맞춰 '로'나 '으로'를 붙인다. ㄹ 받침과 영어 글자(A·B·C)는 '로'. */
export function withDirection(name: string): string {
  const code = name.charCodeAt(name.length - 1) - 0xac00;
  const finalConsonant = code >= 0 && code <= 11171 ? code % 28 : 0;
  return name + (finalConsonant === 0 || finalConsonant === 8 ? '로' : '으로');
}

/** 경로 비교 화면에서 읽을 말. */
export function decisionMessage(decision: Decision, dest: string): string {
  const intro = `${nameOf(dest)}까지 ${Math.round(decision.route?.meters ?? 0)}미터입니다.`;
  const station = decision.chosen?.station.name;
  switch (decision.status) {
    case 'ok': return `${intro} 지금 배터리로 갈 수 있습니다.`;
    case 'swap': return `${intro} ${decision.reason === 'after' ? '배달은 되지만, 그 뒤 교환소까지 갈 배터리가 모자랍니다.' : '배터리가 모자랍니다.'} ${station}에 먼저 들르세요.`;
    case 'emergency': return `${intro} 배터리 여유가 없습니다. 출발 전에 배터리를 바꾸세요.`;
    case 'impossible': return `${intro} 갈 수 있는 교환소가 없습니다. 출발하지 마세요.`;
    default: return '이어진 길이 없습니다.';
  }
}

export interface VoiceMessage { key: string; text: string; repeatable?: boolean }

/** 주행 중 지금 할 말. key가 바뀔 때만 말하고, repeatable이 아니면 한 번 주행에 한 번만 말한다. */
export function driveMessage(state: DriveState, plan: TripPlan, waitingForChoice: boolean): VoiceMessage {
  const destination = plan.path[plan.path.length - 1];
  if (state.arrived) return {key: 'arrived', text: `${nameOf(destination)}에 도착했습니다.`};
  if (waitingForChoice) {
    const station = state.reroute?.chosen?.station.name;
    return {
      key: 'short', repeatable: true,
      text: station ? `배터리가 모자랍니다. ${nameOf(state.nextNode)}에서 ${withDirection(station)} 바꿀까요?` : '배터리가 모자라고, 갈 수 있는 교환소가 없습니다. 안전한 곳에 멈추세요.',
    };
  }
  if (state.slopeDeg > 1) return {key: `climb-${state.nextNode}`, text: `언덕을 오릅니다. 경사 ${Math.round(state.slopeDeg)}도입니다.`};
  if (plan.stationId) {
    const station = nameOf(plan.stationId);
    return state.swapped
      ? {key: 'swapped', text: `${station}에서 배터리를 바꿨습니다. ${withDirection(nameOf(destination))} 갑니다.`}
      : {key: `station-${plan.stationId}`, text: `${withDirection(station)} 안내합니다.`};
  }
  return {key: 'start', text: `${withDirection(nameOf(destination))} 출발합니다.`};
}
