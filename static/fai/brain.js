// FAI mixed-force motion encoder, feedback controller and learned dynamics.
const F32 = Float32Array;
const JOINTS = 29, OBS = 99, HISTORY = 10 * OBS, LATENT = 32, REF = 42;

function network(engine, weights, layers) {
  return layers.map(spec => {
    const end = spec.offset + spec.out * spec.in;
    if (end > weights.length) throw new Error('Incomplete network weights');
    const kernel = engine.matrix(weights.subarray(spec.offset, end), spec.out, spec.in);
    return {
      kernel, y: new F32(spec.out), bias: new F32(spec.bias),
      scale: spec.normWeight && new F32(spec.normWeight),
      shift: spec.normBias && new F32(spec.normBias)
    };
  });
}

function infer(layers, x) {
  for (let l = 0; l < layers.length; l++) {
    const {kernel, y, bias, scale, shift} = layers[l];
    kernel.run(x, y, bias);
    if (l === layers.length - 1) return y;
    if (scale) {
      // World model hidden layers use LayerNorm and SiLU.
      let mean = 0, variance = 0;
      for (let i = 0; i < y.length; i++) mean += y[i];
      mean /= y.length;
      for (let i = 0; i < y.length; i++) variance += (y[i] - mean) ** 2;
      const inv = 1 / Math.sqrt(variance / y.length + 1e-5);
      for (let i = 0; i < y.length; i++) {
        const a = (y[i] - mean) * inv * scale[i] + shift[i];
        y[i] = a / (1 + Math.exp(-a));
      }
    } else {
      // Motion decoder hidden layers use ELU.
      for (let i = 0; i < y.length; i++) if (y[i] < 0) y[i] = Math.expm1(y[i]);
    }
    x = y;
  }
}

// Encode a ten-frame motion target into a latent goal for the controller.
export function makeEncoder(engine, manifest, encoderWeights) {
  const weights = encoderWeights instanceof Uint16Array ? encoderWeights : new Uint16Array(encoderWeights);
  const encoder = network(engine, weights, manifest.encoder);
  const {mean, std} = manifest.goalNorm;
  const x = new F32(730);
  return goal => {
    for (let i = 0; i < x.length; i++) x[i] = (goal[i] - mean[i]) / std[i];
    const latent = infer(encoder, x);
    const z = new F32(LATENT);
    for (let i = 0; i < LATENT; i++) z[i] = Math.tanh(latent[i]);
    return z;
  };
}

function rotation(q, R) {
  const w = q[3], x = q[4], y = q[5], z = q[6];
  const s = 2 / (w*w+x*x+y*y+z*z);
  R[0] = 1-s*(y*y+z*z); R[1] = s*(x*y-w*z);   R[2] = s*(x*z+w*y);
  R[3] = s*(x*y+w*z);   R[4] = 1-s*(x*x+z*z); R[5] = s*(y*z-w*x);
  R[6] = s*(x*z-w*y);   R[7] = s*(y*z+w*x);   R[8] = 1-s*(x*x+y*y);
}

// R maps body vectors to world vectors. All matrices are row-major.
function local(R, x, src, out, dst) {
  const a = x[src], b = x[src+1], c = x[src+2];
  for (let i = 0; i < 3; i++) out[dst+i] = R[i]*a + R[3+i]*b + R[6+i]*c;
}

// Right multiply the base orientation by the predicted local rotation.
function rotateBase(q, d) {
  const a = d[3], b = d[4], c = d[5];
  const half = .5*Math.sqrt(a*a+b*b+c*c);
  const s = half < 1e-7 ? .5 : .5*Math.sin(half)/half;
  const w = Math.cos(half), x = a*s, y = b*s, z = c*s;
  const qw = q[3], qx = q[4], qy = q[5], qz = q[6];
  const rw = qw*w - qx*x - qy*y - qz*z;
  const rx = qw*x + qx*w + qy*z - qz*y;
  const ry = qw*y + qy*w + qz*x - qx*z;
  const rz = qw*z + qz*w + qx*y - qy*x;
  const k = (rw < 0 ? -1 : 1) / Math.sqrt(rw*rw+rx*rx+ry*ry+rz*rz);
  q[3] = rw*k; q[4] = rx*k; q[5] = ry*k; q[6] = rz*k;
}

function memory() {
  return {hist: new F32(HISTORY), prev: new F32(JOINTS), warm: false};
}

export class Brain {
  // Weights are contiguous little-endian float16 matrices. The actor worker
  // can load just the prefix containing the policy decoder.
  constructor(engine, manifest, weights, reference, role = 'forecast') {
    this.cfg = manifest;
    const words = weights instanceof Uint16Array ? weights : new Uint16Array(weights);
    this.ref = reference instanceof F32 ? reference : new F32(reference);
    if (this.ref.length !== REF * manifest.reference.frames) throw new Error('Incomplete reference');
    this.decoder = network(engine, words, manifest.decoder);
    if (role !== 'actor') this.wm = network(engine, words, manifest.wm);
    this.R = new F32(9);
    this.inputs = new F32(LATENT + HISTORY);
    this.features = new F32(139);
    this.targets = new F32(JOINTS);
    this.reset();
  }

  reset() { this.state = memory(); }

  status(qpos, phase) {
    const end = (phase % this.cfg.reference.frames) * REF + REF - 1;
    rotation(qpos, this.R);
    const height = Math.abs(qpos[2] - this.ref[end]);
    const tilt = Math.abs(this.R[8] - this.ref[end-1]);
    return {fallen: height > .25 || tilt > .8, stable: height < .1 && tilt < .3};
  }

  // Snapshot before control() and before modifying qvel for any new impulse.
  // Copies can be sent by postMessage without access to MuJoCo's heap.
  snapshot(qpos, qvel, phase) {
    const {hist, prev, warm} = this.state;
    return {qpos: new F32(qpos), qvel: new F32(qvel), phase, hist: hist.slice(), prev: prev.slice(), warm};
  }

  // Run exactly once per 20 ms control step. The returned motor targets
  // remain valid until the next control() call.
  control(qpos, qvel, phase) {
    const action = this.policy(qpos, qvel, phase, this.state);
    const {defaultQ, alpha} = this.cfg;
    for (let i = 0; i < JOINTS; i++) this.targets[i] = defaultQ[i] + alpha[i]*action[i];
    return this.targets;
  }

  policy(q, v, phase, state) {
    const {inputs, ref, R, cfg} = this;
    const {hist, prev} = state;
    const base = (phase % cfg.reference.frames) * REF;
    rotation(q, R);

    // The actor sees joint states, local angular velocity, projected gravity,
    // previous action and RᵀR_ref, with no external-force observation.
    const k = HISTORY - OBS;
    hist.copyWithin(0, OBS);
    for (let i = 0; i < JOINTS; i++) {
      hist[k+i] = q[7+i] - cfg.defaultQ[i];
      hist[k+29+i] = v[6+i];
      hist[k+64+i] = prev[i];
    }
    for (let i = 0; i < 3; i++) {
      hist[k+58+i] = v[3+i]; // MuJoCo free joint uses body angular velocity.
      hist[k+61+i] = -R[6+i];
      for (let j = 0; j < 2; j++) {
        const f = base + LATENT + j;
        hist[k+93+2*i+j] = R[i]*ref[f] + R[3+i]*ref[f+3] + R[6+i]*ref[f+6];
      }
    }
    const {mean, std} = cfg.obsNorm;
    for (let i = 0; i < OBS; i++) hist[k+i] = (hist[k+i] - mean[i]) / std[i];
    if (!state.warm) {
      for (let i = 0; i < k; i += OBS) hist.copyWithin(i, k);
      state.warm = true;
    }
    for (let i = 0; i < LATENT; i++) inputs[i] = ref[base+i];
    inputs.set(hist, LATENT);
    prev.set(infer(this.decoder, inputs));
    return prev;
  }

  advance(q, v, action, pulses, offset) {
    const {features: x, R, cfg} = this;
    const length = Math.sqrt(R[0]*R[0] + R[3]*R[3] + 1e-9);
    const c = R[0]/length, s = R[3]/length;
    x[0] = q[2];
    // First two columns of the heading-relative rotation.
    for (let i = 0; i < 2; i++) {
      x[1+i] = c*R[i] + s*R[3+i];
      x[3+i] = c*R[3+i] - s*R[i];
      x[5+i] = R[6+i];
    }
    local(R, v, 0, x, 7);
    for (let i = 0; i < 3; i++) x[10+i] = v[3+i];
    for (let i = 0; i < JOINTS; i++) {
      x[13+i] = q[7+i];
      x[42+i] = v[6+i];
    }
    x.set(action, 71);
    x.fill(0, 100, 139);
    x[100] = .25 / .45; // Normalized context for friction 1, zero offsets.
    if (pulses && offset + 6 <= pulses.length) {
      local(R, pulses, offset, x, 133);
      local(R, pulses, offset+3, x, 136);
    }
    const {wmInNorm: input, wmOutNorm: output} = cfg;
    for (let i = 0; i < x.length; i++) x[i] = (x[i] - input.mean[i]) / input.std[i];
    const d = infer(this.wm, x);
    for (let i = 0; i < d.length; i++) d[i] = d[i]*output.std[i] + output.mean[i];

    // Position increments are in the yaw frame, velocity increments in the
    // old base frame. Express the new angular velocity in the new base.
    q[0] += c*d[0] - s*d[1];
    q[1] += s*d[0] + c*d[1];
    q[2] += d[2];
    const wx = v[3] + d[9], wy = v[4] + d[10], wz = v[5] + d[11];
    for (let i = 0; i < 3; i++) {
      const j = 3*i;
      v[i] += R[j]*d[6] + R[j+1]*d[7] + R[j+2]*d[8];
      v[3+i] = R[j]*wx + R[j+1]*wy + R[j+2]*wz;
    }
    rotateBase(q, d);
    rotation(q, R);
    local(R, v, 3, v, 3);
    for (let i = 0; i < JOINTS; i++) {
      q[7+i] += d[12+i];
      v[6+i] += d[41+i];
    }
  }

  // Each schedule row consists of the instantaneous velocity jump followed
  // by the sustained force × 0.02 / mass, both world xyz vectors. Omitted
  // trailing rows are zero. Include the starting pose in the flat result.
  predict(snapshot, pulses, steps = 32, guard) {
    if (!this.wm) throw new Error('Prediction requires a forecast worker');
    const {qpos, qvel, phase, hist, prev, warm} = snapshot;
    const q = qpos.slice(), v = qvel.slice();
    const branch = {hist: hist.slice(), prev: prev.slice(), warm};
    const path = new F32((steps+1)*36);
    path.set(q);
    for (let i = 0; i < steps; i++) {
      const action = this.policy(q, v, phase+i, branch);
      if (guard && pulses) {
        // Re-evaluate the same limit along the imagined body states. A
        // continued drag can taper or pause while the policy recovers.
        const row = pulses.subarray(6*i, 6*i+6);
        const impulse = row.subarray(0,3), push = row.subarray(3);
        const {impulse:jump, force} = guard.step(q, v,
          impulse.some(Boolean) ? impulse : null,
          push.some(Boolean) ? push.map(x => x * guard.mass / .02) : null);
        row.fill(0);
        if (jump) impulse.set(jump);
        if (force) push.set(force.map(x => x*.02/guard.mass));
      }
      this.advance(q, v, action, pulses, 6*i);
      path.set(q, (i+1)*36);
    }
    return path;
  }
}
