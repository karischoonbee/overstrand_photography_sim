// Where things really are. World metres: x east, y up, z south, origin at UTM 34S 360000 E 6190000 N (between Hermanus and Hangklip).
const a = 6378137, f = 1 / 298.257223563, k0 = .9996, e2 = f * (2 - f), n = f / (2 - f), A = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64), al = [n / 2 - 2 / 3 * n * n + 5 / 16 * n ** 3, 13 / 48 * n * n - 3 / 5 * n ** 3, 61 / 240 * n ** 3], L0 = 21 * Math.PI / 180;
export function ll(lat, lon) { // latitude, longitude (degrees) -> { x, z }, good to a few centimetres
  const p = lat * Math.PI / 180, l = lon * Math.PI / 180 - L0, s = Math.sin(p), q = 2 * Math.sqrt(n) / (1 + n), t = Math.sinh(Math.atanh(s) - q * Math.atanh(q * s)), xi = Math.atan2(t, Math.cos(l)), et = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t)); let E = et, N = xi;
  for (let j = 1; j < 4; j++) { E += al[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * et); N += al[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * et); }
  return { x: 500000 + k0 * A * E - 360000, z: 6190000 - (1e7 + k0 * A * N) };
}
