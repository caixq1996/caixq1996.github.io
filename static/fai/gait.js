// Generate a periodic motion target at startup. The simulated state is
// integrated separately by MuJoCo and can depart freely from this target.
const TAU = 2 * Math.PI;
const { sin, cos, atan2, fround: f } = Math;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));

function stridePose(t, manifest) {
  const g = manifest.gait;
  const phase = TAU * (t - (g.stance - .5) / 2);
  const y = g.side * sin(phase);
  const z = g.zmin + g.bob * sin(phase) ** 2;
  const yaw = -g.yaw * cos(phase) + g.yaw_offset;
  const q = new Float32Array(manifest.defaultQ);
  q[12] = -1.6 * yaw;
  q[13] = -.4 * y;
  q[14] = .045;

  for (const side of [1, -1]) {
    const arm = side === 1 ? 15 : 22;
    q[arm] = .06 + side * g.arm * cos(phase);
    q[arm + 1] = side * (.19 + .03 * cos(2 * phase));
    q[arm + 3] = .53 + side * .09 * cos(phase);

    // Each foot stays planted during stance and swings forward with
    // smoothstep timing. Two-link inverse kinematics gives the leg angles.
    const s = (t + (side === 1 ? 0 : .5)) % 1;
    const u = clamp((s - g.stance) / (1 - g.stance), 0, 1);
    const stride = g.speed * manifest.reference.dt * g.frames;
    const x = stride * (g.stance / 2 - s + (3 - 2*u) * u*u) + g.step_offset;
    const dx = x + side * .1185 * sin(yaw);
    const dy = side * (g.hipwidth - .1185) - y;
    const dz = z - .1027 - .0546 - g.lift * sin(Math.PI*u) ** 2;
    const a = .3366, b = .30001;
    const knee = Math.acos(clamp((dx*dx + dy*dy + dz*dz - a*a - b*b) / (2*a*b), -1, .994));
    const hip = -atan2(dx, dz) - atan2(b*sin(knee), a + b*cos(knee));
    const roll = atan2(dy, dz - .03);
    q.set([hip - g.pitch, roll, -yaw, knee, -hip - knee + .21*sin(TAU*u), -roll],
      side === 1 ? 0 : 6);
  }
  for (let j = 0; j < q.length; j++) q[j] = clamp(q[j], manifest.qLo[j], manifest.qHi[j]);
  const c = cos(yaw), s = sin(yaw), cp = cos(g.pitch), sp = sin(g.pitch);
  const R = [c*cp, -s, c*sp, s*cp, c, s*sp, -sp, 0, cp];
  return { y, z, yaw, q, R };
}

export function walkTargets(manifest, encode) {
  const { frames, dt } = manifest.reference;
  const { speed, start } = manifest.gait;
  const cycle = Array.from({length: frames}, (_, i) => stridePose((i + start) / frames, manifest));
  const x = i => f(f(i * f(dt)) * f(speed));
  const y = p => f(f(p.y) - f(cycle[0].y));

  // Central differences wrap around the stride. Root velocities are
  // expressed in the moving body frame, not in the initial heading frame.
  const features = cycle.map(({R, q}, i) => {
    const prev = cycle[(i + frames - 1) % frames], next = cycle[(i + 1) % frames];
    const vy = (next.y - prev.y) / (2*dt), vz = (next.z - prev.z) / (2*dt);
    const wz = (next.yaw - prev.yaw) / (2*dt);
    const row = new Float32Array(64);
    for (let j = 0; j < 3; j++) {
      row[j] = R[j]*speed + R[j+3]*vy + R[j+6]*vz;
      row[j+3] = R[j+6]*wz;
    }
    row.set(q, 6);
    for (let j = 0; j < q.length; j++) {
      row[35+j] = f(.1) * f(f(next.q[j] - prev.q[j]) / f(2*dt));
    }
    return row;
  });

  // The learned motion encoder expects ten future samples of 73 features
  // each. Its output is a goal, independent of the actual simulated motion.
  const goal = new Float32Array(730), targets = new Float32Array(frames * 42);
  for (let i = 0; i < frames; i++) {
    const p = cycle[i];
    const fx = f(p.R[0]), fy = f(p.R[3]);
    const norm = f(Math.sqrt(f(f(fx*fx) + f(fy*fy)) + 1e-9));
    const c = f(fx / norm), s = f(fy / norm);
    for (let k = 1; k <= 10; k++) {
      const j = (i + k) % frames, next = cycle[j], base = (k - 1) * 73;
      const dx = f(x(i+k) - x(i)), dy = f(y(next) - y(p));
      goal[base] = f(c*dx) + f(s*dy);
      goal[base+1] = f(c*dy) - f(s*dx);
      goal[base+2] = f(next.z) - f(p.z);
      // First two columns of the future orientation in the current heading.
      for (let col = 0; col < 2; col++) {
        const a = f(next.R[col]), b = f(next.R[col+3]);
        goal[base+3+col] = f(c*a) + f(s*b);
        goal[base+5+col] = f(c*b) - f(s*a);
        goal[base+7+col] = next.R[col+6];
      }
      goal.set(features[j], base+9);
    }
    targets.set(encode(goal), i*42);
    targets.set(p.R, i*42 + 32);
    targets[i*42 + 41] = p.z;
  }
  return targets;
}
