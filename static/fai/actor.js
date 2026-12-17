// Physics gets a dedicated clock. Predictions never block a control step.
import { BalanceGuard } from './guard.js';
import { createPhysics } from './physics.js';
import { initKernel } from './kernel.js';
import { Brain, makeEncoder } from './brain.js';
import { walkTargets } from './gait.js';

let sim, brain, start, timer, due, running = false, speed = 1;
let frame = 0, epoch = 0, fallen = 0, impulse = null, force = null, remaining = 0;
const dt = 20;
let contact = false, guard, delivered;

function send() {
  const snapshot = brain.snapshot(sim.qpos, sim.qvel, frame);
  postMessage({type:'state', epoch, frame, snapshot, fallen:!!fallen, remaining, running,
    credit:guard.credit, requested:force, force:force && delivered?.force, delivered});
}

function reset() {
  epoch++;
  frame = fallen = 0;
  impulse = force = null; remaining = 0;
  sim.reset(start.qpos, start.qvel);
  contact = false;
  delivered = null;
  guard.reset();
  brain.reset();
  send();
}

function step() {
  if (!running) return;
  // Capture the actual onset, before the controller or solver advances.
  // This is also the seed for the five-pose comparison below the studio.
  const credit = guard.credit;
  delivered = guard.step(sim.qpos, sim.qvel, impulse, force);
  if (delivered.impulse || (delivered.force && !contact)) {
    postMessage({type:'onset', snapshot:brain.snapshot(sim.qpos, sim.qvel, frame),
      epoch, credit, requested:force, impulse:delivered.impulse, force:delivered.force,
      limited:delivered.limited, remaining});
  }
  contact = !!(force && (contact || delivered.force));
  const targets = brain.control(sim.qpos, sim.qvel, frame++);
  sim.step(targets, delivered.impulse, delivered.force);
  if (remaining > 0 && --remaining === 0) { force = null; contact = false; }
  impulse = null;
  if (brain.status(sim.qpos, frame).fallen || fallen) fallen++;
  if (fallen > 68 || !sim.qpos.every(Number.isFinite) || Math.abs(sim.qpos[2]) > 9) reset();
  else send();
  // Cap clock debt after a stalled tab. Never change the physics dt.
  due = Math.max(due + dt/speed, performance.now() - dt);
  timer = setTimeout(step, Math.max(0, due - performance.now()));
}

onmessage = async ({data}) => {
  try {
    if (data.type === 'load') {
      let kernel;
      [sim, kernel] = await Promise.all([createPhysics(), initKernel()]);
      const {manifest, encoder, weights} = data;
      start = manifest.reference;
      guard = new BalanceGuard(sim.mass);
      const reference = walkTargets(manifest, makeEncoder(kernel, manifest, encoder));
      brain = new Brain(kernel, manifest, weights, reference, 'actor');
      postMessage({type:'ready', reference, mass:sim.mass});
      reset();
      return;
    }
    if (data.reset) reset();
    if (data.impulse) {
      impulse = impulse ? impulse.map((v,i) => v + data.impulse[i]) : data.impulse;
    }
    if ('force' in data) { force = data.force; remaining = data.duration || 0; if (!force) contact = false; }
    if (data.speed) speed = data.speed;
    if (data.run === true && !running) {
      running = true;
      due = performance.now();
      step();
    } else if (data.run === false && running) {
      running = false;
      clearTimeout(timer);
      send();
    }
  } catch (err) { postMessage({type:'error', reason:String(err)}); }
};
