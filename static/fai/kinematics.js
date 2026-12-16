// Unitree G1 29-DoF, revision 1.0. Body offsets and hinge axes from mjlab
// g1.xml, in replay/meshes.json order. See replay/G1-NOTICES.txt.
// [parent mesh, qpos index (-1 = rigid), axis (0/1/2 = X/Y/Z), xyz, optional wxyz]
const links = [
  [-1, 0, 0, 0, 0, 0], // pelvis
  [0, -1, 0, 0, 0, 0], // pelvis_contour_link
  [0, 7, 1, 0, 0.064452, -0.1027], // left_hip_pitch_link
  [2, 8, 0, 0, 0.052, -0.030465, 0.996179, 0, -0.0873386, 0], // left_hip_roll_link
  [3, 9, 2, 0.025001, 0, -0.12412], // left_hip_yaw_link
  [4, 10, 1, -0.078273, 0.0021489, -0.17734, 0.996179, 0, 0.0873386, 0], // left_knee_link
  [5, 11, 1, 0, -9.4445e-05, -0.30001], // left_ankle_pitch_link
  [6, 12, 0, 0, 0, -0.017558], // left_ankle_roll_link
  [0, 13, 1, 0, -0.064452, -0.1027], // right_hip_pitch_link
  [8, 14, 0, 0, -0.052, -0.030465, 0.996179, 0, -0.0873386, 0], // right_hip_roll_link
  [9, 15, 2, 0.025001, 0, -0.12412], // right_hip_yaw_link
  [10, 16, 1, -0.078273, -0.0021489, -0.17734, 0.996179, 0, 0.0873386, 0], // right_knee_link
  [11, 17, 1, 0, 9.4445e-05, -0.30001], // right_ankle_pitch_link
  [12, 18, 0, 0, 0, -0.017558], // right_ankle_roll_link
  [0, 19, 2, 0, 0, 0], // waist_yaw_link
  [14, 20, 0, -0.0039635, 0, 0.044], // waist_roll_link
  [15, 21, 1, 0, 0, 0], // torso_link
  [16, -1, 0, 0.0039635, 0, -0.044], // logo_link
  [16, -1, 0, 0.0039635, 0, -0.044], // head_link
  [16, 22, 1, 0.0039563, 0.10022, 0.24778, 0.990264, 0.139201, 1.38722e-05, -9.86868e-05], // left_shoulder_pitch_link
  [19, 23, 0, 0, 0.038, -0.013831, 0.990268, -0.139172, 0, 0], // left_shoulder_roll_link
  [20, 24, 2, 0, 0.00624, -0.1032], // left_shoulder_yaw_link
  [21, 25, 1, 0.015783, 0, -0.080518], // left_elbow_link
  [22, 26, 0, 0.1, 0.00188791, -0.01], // left_wrist_roll_link
  [23, 27, 1, 0.038, 0, 0], // left_wrist_pitch_link
  [24, 28, 2, 0.046, 0, 0], // left_wrist_yaw_link
  [25, -1, 0, 0.0415, 0.003, 0], // left_rubber_hand
  [16, 29, 1, 0.0039563, -0.10021, 0.24778, 0.990264, -0.139201, 1.38722e-05, 9.86868e-05], // right_shoulder_pitch_link
  [27, 30, 0, 0, -0.038, -0.013831, 0.990268, 0.139172, 0, 0], // right_shoulder_roll_link
  [28, 31, 2, 0, -0.00624, -0.1032], // right_shoulder_yaw_link
  [29, 32, 1, 0.015783, 0, -0.080518], // right_elbow_link
  [30, 33, 0, 0.1, -0.00188791, -0.01], // right_wrist_roll_link
  [31, 34, 1, 0.038, 0, 0], // right_wrist_pitch_link
  [32, 35, 2, 0.046, 0, 0], // right_wrist_yaw_link
  [33, -1, 0, 0.0415, -0.003, 0], // right_rubber_hand
];

// Input is a 36-float MuJoCo pose (xyz, wxyz, 29 hinges in radians) at
// float index offset. Reuse out, a 35 × 7 array of world poses (xyz, xyzw).
export function forward(qpos, offset, out) {
  out[0] = qpos[offset];
  out[1] = qpos[offset + 1];
  out[2] = qpos[offset + 2];
  const w = qpos[offset + 3], x = qpos[offset + 4];
  const y = qpos[offset + 5], z = qpos[offset + 6];
  const scale = 1 / Math.sqrt(w*w + x*x + y*y + z*z);
  out[3] = x * scale;
  out[4] = y * scale;
  out[5] = z * scale;
  out[6] = w * scale;

  for (let i = 1; i < links.length; ++i) {
    const link = links[i];
    const p = link[0] * 7, o = i * 7;
    const px = out[p+3], py = out[p+4], pz = out[p+5], pw = out[p+6];
    const dx = link[3], dy = link[4], dz = link[5];
    // Rotate the body offset by the parent's orientation.
    const tx = 2 * (py*dz - pz*dy);
    const ty = 2 * (pz*dx - px*dz);
    const tz = 2 * (px*dy - py*dx);
    out[o]   = out[p]   + dx + pw*tx + py*tz - pz*ty;
    out[o+1] = out[p+1] + dy + pw*ty + pz*tx - px*tz;
    out[o+2] = out[p+2] + dz + pw*tz + px*ty - py*tx;

    // Compose parent × fixed body rotation × local hinge rotation.
    let a = px, b = py, c = pz, d = pw;
    if (link.length > 6) {
      const fw = link[6], fx = link[7], fy = link[8], fz = link[9];
      a = pw*fx + px*fw + py*fz - pz*fy;
      b = pw*fy + py*fw + pz*fx - px*fz;
      c = pw*fz + pz*fw + px*fy - py*fx;
      d = pw*fw - px*fx - py*fy - pz*fz;
    }
    const half = link[1] < 0 ? 0 : qpos[offset + link[1]] * .5;
    const k = 1 / Math.sqrt(a*a + b*b + c*c + d*d);
    const co = Math.cos(half) * k, si = Math.sin(half) * k;
    const ax = link[2] === 0 ? si : 0;
    const ay = link[2] === 1 ? si : 0;
    const az = link[2] === 2 ? si : 0;
    out[o+3] = a*co + d*ax + b*az - c*ay;
    out[o+4] = b*co + d*ay + c*ax - a*az;
    out[o+5] = c*co + d*az + a*ay - b*ax;
    out[o+6] = d*co - a*ax - b*ay - c*az;
  }
  return out;
}
