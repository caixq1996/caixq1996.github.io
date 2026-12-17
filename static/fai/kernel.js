// Matrix rows are independent outputs. Expand IEEE binary16 once, packing
// each block of 16 rows column-first for four parallel f32x4 dot products.
export async function initKernel() {
  const response = await fetch(new URL('./kernel.wasm', import.meta.url));
  if (!response.ok) throw new Error('Could not load the inference kernel.');
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
  const { memory, matvec } = instance.exports;
  const half = new Float32Array(65536);
  for (let i = 0; i < 32768; ++i) {
    const exp = i >> 10, frac = i & 1023;
    const normal = (1024 + frac) * 2 ** (exp - 25);
    half[i] = exp === 0 ? frac * 2 ** -24 : exp === 31 ? (frac ? NaN : Infinity) : normal;
    half[i + 32768] = -half[i];
  }

  // 2048 floats of input, then 2048 floats of output, then all packed matrices.
  let top = 4096;
  let heap = new Float32Array(memory.buffer);
  function matrix(weights, rows, cols) {
    if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1 ||
        rows > 2048 || cols > 2048 || weights.length !== rows * cols) {
      throw new RangeError('Unexpected matrix dimensions.');
    }
    const m = (rows + 15) & ~15;
    const n = (cols + 3) & ~3;
    const base = top;
    top += m * n;
    if (top > heap.length) {
      memory.grow(Math.ceil((top - heap.length) / 16384));
      heap = new Float32Array(memory.buffer);
    }
    // Unused edge lanes are zero because this allocation is fresh.
    for (let r = 0; r < rows; ++r) {
      let pos = base + (r & ~15) * n + (r & 15);
      for (let i = r * cols, end = i + cols; i < end; ++i, pos += 16) {
        heap[pos] = half[weights[i]];
      }
    }

    function run(input, output, bias) {
      if (input.length !== cols || output.length !== rows || (bias && bias.length !== rows)) {
        throw new RangeError('Unexpected activation dimensions.');
      }
      heap.set(input);
      heap.fill(0, cols, n);
      // WASM uses byte addresses. Odd and even columns use separate accumulators.
      matvec(base * 4, m, n);
      for (let r = 0; r < rows; ++r) output[r] = heap[2048 + r] + (bias ? bias[r] : 0);
      return output;
    }
    return { run };
  }
  return { matrix };
}
