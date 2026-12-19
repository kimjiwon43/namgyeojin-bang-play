export function packBits(values) {
  const bytes = new Uint8Array(Math.ceil(values.length / 8));
  values.forEach((value, i) => { if (value) bytes[i >> 3] |= 1 << (i & 7); });
  let binary = '';
  bytes.forEach(byte => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}
export function unpackBits(encoded, length) {
  const binary = atob(encoded);
  return Array.from({length}, (_, i) => !!(binary.charCodeAt(i >> 3) & (1 << (i & 7))));
}
