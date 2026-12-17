// Separate memory from the controller. Each rollout receives its own copy
// of the physical state and the last ten policy observations.
import { BalanceGuard } from './guard.js';
import { initKernel } from './kernel.js';
import { Brain } from './brain.js';

let brain;
onmessage = async ({data}) => {
  try {
    if (data.type === 'load') {
      brain = new Brain(await initKernel(), data.manifest, data.weights, data.reference);
      postMessage({type:'ready'});
      return;
    }
    const {snapshot, pulses, epoch, sequence, revision, steps} = data;
    const guard = new BalanceGuard(data.mass, data.credit);
    const path = brain.predict(snapshot, pulses, steps, guard);
    postMessage({type:'prediction', epoch, sequence, revision, path, frame:snapshot.phase}, [path.buffer]);
  } catch (err) { postMessage({type:'error', reason:String(err)}); }
};
