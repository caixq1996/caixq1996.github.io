// Paired five-seed means for the sustained-force scan. Rates in percent.
export const cells = [
  {"duration": 0.1, "impulse": 1, "dr": {"recovery": 99.95, "falls": 0.1, "score": 0.62703}, "fai": {"recovery": 99.46667, "falls": 1.35, "score": 0.67969}},
  {"duration": 0.1, "impulse": 2, "dr": {"recovery": 89.38333, "falls": 10.41667, "score": 0.33347}, "fai": {"recovery": 99.15, "falls": 1.43333, "score": 0.54558}},
  {"duration": 0.1, "impulse": 3, "dr": {"recovery": 28.76667, "falls": 70.48333, "score": 0.05014}, "fai": {"recovery": 93.01667, "falls": 7.3, "score": 0.34226}},
  {"duration": 0.1, "impulse": 4, "dr": {"recovery": 8.38333, "falls": 91.2, "score": 0.01191}, "fai": {"recovery": 48.93333, "falls": 50.73333, "score": 0.0449}},
  {"duration": 0.2, "impulse": 1, "dr": {"recovery": 99.98333, "falls": 0.05, "score": 0.64163}, "fai": {"recovery": 99.48333, "falls": 1.31667, "score": 0.70302}},
  {"duration": 0.2, "impulse": 2, "dr": {"recovery": 94.46667, "falls": 5.51667, "score": 0.37854}, "fai": {"recovery": 99.36667, "falls": 1.33333, "score": 0.60003}},
  {"duration": 0.2, "impulse": 3, "dr": {"recovery": 43.43333, "falls": 55.71667, "score": 0.09325}, "fai": {"recovery": 98.5, "falls": 2.03333, "score": 0.46681}},
  {"duration": 0.2, "impulse": 4, "dr": {"recovery": 13.38333, "falls": 86.0, "score": 0.02175}, "fai": {"recovery": 89.83333, "falls": 10.31667, "score": 0.2734}},
  {"duration": 0.4, "impulse": 1, "dr": {"recovery": 100.0, "falls": 0.08333, "score": 0.66764}, "fai": {"recovery": 99.46667, "falls": 1.43333, "score": 0.70887}},
  {"duration": 0.4, "impulse": 2, "dr": {"recovery": 98.81667, "falls": 1.45, "score": 0.45087}, "fai": {"recovery": 99.43333, "falls": 1.28333, "score": 0.62675}},
  {"duration": 0.4, "impulse": 3, "dr": {"recovery": 75.56667, "falls": 23.63333, "score": 0.19518}, "fai": {"recovery": 99.16667, "falls": 1.45, "score": 0.53076}},
  {"duration": 0.4, "impulse": 4, "dr": {"recovery": 35.61667, "falls": 63.15, "score": 0.05696}, "fai": {"recovery": 98.33333, "falls": 2.21667, "score": 0.41008}}
];

// Mean window returns. The impulse comparison uses impulse-only training
// (Table 1). The remaining three columns use general-force training (Table 3).
export const scores = [
  ['FAI · learned', .477, .667, .759, .815],
  ['FAI · analytic', .482, .635, .744, .804],
  ['FAI · site-coded', null, .666, .757, .811],
  ['Collection only', .362, .593, .688, .801],
  ['No-force ref.', .038, .587, .693, .829],
  ['PPO + force DR', .295, .534, .646, .728],
  ['OmniH2O', .258, .496, .596, .680],
  ['HIM', .307, .508, .608, .676],
  ['RMA-style', .200, null, null, null],
  ['RARL adaptation', .394, null, null, null]
];
export const notes = [
  'Impulse-only training. At 4–6 m/s, both FAI variants lead all five robust baselines. The analytic variant directly applies the known jump in velocity.',
  'General-force training. Triangular and half-sine pulses were absent from training. Learned FAI gains 0.074 window return over collection only.',
  'General-force training. Pushes last 0.6–0.8 seconds, beyond the training range. Learned FAI gains 0.071 over collection only.',
  'General-force training. These six new sites include both wrists, where the forces are mild. The no-force reference leads here.'
];
