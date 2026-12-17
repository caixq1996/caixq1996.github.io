// Single-threaded MuJoCo runs inside the module worker. One model per worker,
// separate MjData for each controller. No cross-origin isolation is required.
import loadMujoco from './vendor/mujoco.js';

let sharedModel;
async function loadModel() {
  const [mj, response] = await Promise.all([
    loadMujoco(),
    fetch(new URL('./g1.xml', import.meta.url))
  ]);
  if (!response.ok) throw new Error('Could not load the G1 physics model.');
  const model = mj.MjModel.from_xml_string(await response.text());
  if (model.nq !== 36 || model.nv !== 35 || model.nu !== 29 ||
      model.opt.timestep !== .005) throw new Error('Unexpected G1 model dimensions or timestep.');
  const torso = model.body('torso_link');
  const offset = torso.id * 6;
  torso.delete();
  return {mj, model, offset, mass: mj.mj_getTotalmass(model)};
}

export async function createPhysics() {
  const {mj, model, offset, mass} = await (sharedModel ??= loadModel());
  const data = new mj.MjData(model);
  return {
    // Always get fresh views if the WASM heap has grown.
    get qpos() { return data.qpos; },
    get qvel() { return data.qvel; },
    mass,
    reset(qpos, qvel) {
      mj.mj_resetData(model, data);
      data.qpos.set(qpos);
      data.qvel.set(qvel);
      data.ctrl.set(data.qpos.subarray(7));
      mj.mj_forward(model, data);
    },
    step(ctrl, impulse, force) {
      data.ctrl.set(ctrl);
      const velocity = data.qvel;
      const wrench = data.xfrc_applied;
      for (let i = 0; i < 3; i++) {
        // World-frame jump once at the start of the 20 ms control interval.
        velocity[i] += impulse?.[i] ?? 0;
        // World-frame torso force in newtons, held over all four substeps.
        wrench[offset + i] = force?.[i] ?? 0;
      }
      for (let i = 0; i < 4; i++) mj.mj_step(model, data);
    },
    dispose() { data.delete(); }
  };
}
