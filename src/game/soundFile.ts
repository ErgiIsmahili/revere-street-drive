/** One byte of the telephone's way of writing down sound (mu-law), as a sample. */
function fromByte(byte: number): number {
  const b = ~byte & 0xff;
  const size = ((((b & 0xf) << 3) + 132) << ((b >> 4) & 7)) - 132;
  return (b & 0x80 ? -size : size) / 32768;
}

/** The samples of a plain sound file with one channel, of 16 bits or one byte each. */
export function samplesOf(file: ArrayBuffer): Float32Array {
  const view = new DataView(file);
  const thin = view.getUint16(34, true) === 8;
  let at = 12;
  while (view.getUint32(at) !== 0x64617461) at += 8 + view.getUint32(at + 4, true); // "data"
  const wave = new Float32Array(view.getUint32(at + 4, true) / (thin ? 1 : 2));
  at += 8;
  for (let i = 0; i < wave.length; i++) wave[i] = thin ? fromByte(view.getUint8(at + i)) : view.getInt16(at + i * 2, true) / 32768;
  return wave;
}
