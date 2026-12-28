/** check_camera_tracking.py가 만든 사진마다 찾은 위치와 실제 위치의 차이를 출력한다. 15mm를 넘으면 실패. */
import {readFileSync} from 'node:fs';
import {createBoxTracker} from '../src/vision/boxTracker.js';

const {width, height, cases} = JSON.parse(readFileSync(process.argv[2], 'utf8'));
let failed = 0, worst = 0;
for (const test of cases) {
  const image = {width, height, data: new Uint8ClampedArray(readFileSync(test.path))};
  const started = performance.now();
  const {cornersSeen, box} = createBoxTracker(1200)(image);
  const elapsed = Math.round(performance.now() - started);
  const error = box ? Math.hypot(box.x - test.x, box.y - test.y) : Infinity;
  const turn = box ? Math.abs((box.headingDeg - test.heading + 540) % 360 - 180) : Infinity;
  worst = Math.max(worst, error);
  if (error > 15 || turn > 10) failed++;
  console.log(`${test.name} (${test.x}, ${test.y}) 모서리 ${cornersSeen}/4, 위치 차이 ${error.toFixed(1)}mm, 방향 차이 ${turn.toFixed(1)}°, ${elapsed}ms`);
}
console.log(failed ? `실패 ${failed}/${cases.length}` : `모두 통과. 가장 큰 차이 ${worst.toFixed(1)}mm`);
process.exit(failed ? 1 : 0);
