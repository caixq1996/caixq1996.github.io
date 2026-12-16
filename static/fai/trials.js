import { forward } from './kinematics.js';

export const onset = 20, frames = 111, horizon = 32, fps = 50;
export const starts = [onset, onset+5, onset+15];
export const durations = [0,5,10,20];

async function fetchAsset(name) {
  const res = await fetch('replay/' + name);
  if (!res.ok) throw new Error('Could not load ' + name);
  return name.endsWith('.json') ? res.json() : res.arrayBuffer();
}

// Demo data use the same mixed-force checkpoint pair as the paper example.
// Layout per arm / direction / magnitude / duration: 111 MuJoCo poses,
// then three independent 32-step imagined rollouts with their initial states.
// Signed 16-bit fixed-point qpos contain xyz, wxyz and 29 joint angles.
export async function loadTrials() {
  const [meta, file, original] = await Promise.all(
    ['trials.json','trials.bin','poses.bin'].map(fetchAsset)
  );
  const packed = new Int16Array(file);
  const recorded = new Float32Array(original);
  const width = 36, stride = (frames + starts.length*(horizon+1))*width;
  const links = 35*7;
  if (packed.length !== 128*stride || recorded.length !== 2*frames*links) {
    throw new Error('Incomplete replay');
  }

  function trial({paper, direction, strength, duration, branch}, side) {
    if (paper) {
      const pos = recorded.subarray(side*frames*links, (side+1)*frames*links);
      return {
        pose: n => pos.subarray(n*links,(n+1)*links), prediction: () => null,
        dir: side ? [.20458,-.97885,0] : [.14157,-.98993,0],
        height: n => pos[n*links+2], imaginedHeight: () => null,
        fall: side ? -1 : 39, recovery: side ? 62 : -1, valid: false
      };
    }
    const id = ((side*4+direction)*4+strength-1)*4+duration;
    const poses = Float32Array.from(packed.subarray(id*stride,(id+1)*stride),v => v/meta.scale);
    const sim = new Float32Array(links), imag = new Float32Array(links);
    const begin = starts[branch];
    const future = frames + branch*(horizon+1);
    const fall = meta.fall[id], valid = fall<0 || fall>begin;
    function offset(n) {
      if (!valid || n < begin || n > begin+horizon) return -1;
      return (future + n - begin)*width;
    }
    const endGap = [0,1].map(axis =>
      poses[(future+horizon)*width+axis] - poses[(begin+horizon)*width+axis]);
    return {
      endGap,
      pose: n => forward(poses,n*width,sim),
      prediction: n => offset(n)<0 ? null : forward(poses,offset(n),imag),
      height: n => poses[n*width+2],
      imaginedHeight: n => offset(n)<0 ? null : poses[offset(n)+2],
      dir: meta.directions[side][direction],
      fall, recovery:meta.recovery[id], valid
    };
  }
  return {trial,kg:meta.kg,directions:meta.directions[0]};
}
