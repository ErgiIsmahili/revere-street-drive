import workletUrl from './engine.worklet.ts?worker&url';
import { BANK_RATE, ENGINE_BANKS, type BankName } from '../data/engineLoops';
import { EngineMix, type Tape, type Word } from './engineVoice';
import type { Engine, Motor } from './engines';
import type { Revs } from './gearbox';

const FILES = import.meta.glob<string>('../assets/engines/*.wav', { query: '?url', import: 'default', eager: true });

/** The samples of a plain 16 bit sound file with one channel. */
function samples(file: ArrayBuffer): Float32Array {
  const view = new DataView(file);
  let at = 12;
  while (view.getUint32(at) !== 0x64617461) at += 8 + view.getUint32(at + 4, true); // "data"
  const wave = new Float32Array(view.getUint32(at + 4, true) / 2);
  for (let i = 0; i < wave.length; i++) wave[i] = view.getInt16(at + 8 + i * 2, true) / 32768;
  return wave;
}

/** The engine of the vehicle the player is in. */
export class EngineSound {
  /** The recordings that have arrived, or are on their way. */
  private readonly tapes = new Map<BankName, Promise<Tape | null>>();
  private say: ((word: Word) => void) | null = null;
  private engine: Engine | Motor | null = null;
  private runs = false;
  /** It was switched off, so it needs the starter to come back. */
  private off = false;

  constructor(private readonly ctx: AudioContext, private readonly out: AudioNode) {
    void this.open();
  }

  /** Call each frame while somebody drives. */
  public drive(engine: Engine | Motor, { rpm, load, gear }: Revs, nitro: boolean): void {
    if (!this.say) return;
    if (engine !== this.engine) {
      this.engine = engine;
      this.runs = false;
      this.say({ engine });
      if ('tape' in engine) {
        void this.tape(engine.tape.bank).then((tape) => {
          // Until then it was worked out. Now the real one takes over, without the starter
          if (!tape || engine !== this.engine) return;
          this.say?.({ engine, tape });
          if (this.runs) this.say?.({ run: true, crank: false });
        });
      }
    }
    if (!this.runs) {
      this.runs = true;
      this.say({ run: true, crank: this.off && gear === 0 });
      this.off = false;
    }
    this.say({ rpm, load, nitro });
  }

  /** `off` is whether somebody turned the key, and not only the sound. */
  public stop(off: boolean): void {
    this.off ||= off;
    if (!this.runs) return;
    this.runs = false;
    this.say?.({ run: false });
  }

  private tape(name: BankName): Promise<Tape | null> {
    let tape = this.tapes.get(name);
    if (!tape) {
      tape = fetch(FILES[`../assets/engines/${name}.wav`])
        .then(async (response) => (response.ok ? { bank: ENGINE_BANKS[name], rate: BANK_RATE, wave: samples(await response.arrayBuffer()) } : null))
        .catch(() => null)
        .then((got) => {
          if (!got) this.tapes.delete(name); // the next time somebody gets in, it tries again
          return got;
        });
      this.tapes.set(name, tape);
    }
    return tape;
  }

  private async open(): Promise<void> {
    const { ctx, out } = this;
    try {
      await ctx.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(ctx, 'engine', { numberOfInputs: 0, outputChannelCount: [2] });
      node.connect(out);
      this.say = (word) => node.port.postMessage(word);
    } catch {
      // Old browsers have no sound thread, and neither has a page without https
      const mix = new EngineMix(ctx.sampleRate);
      const node = ctx.createScriptProcessor(2048, 0, 2);
      node.onaudioprocess = ({ outputBuffer }) => mix.fill(outputBuffer.getChannelData(0), outputBuffer.getChannelData(1));
      node.connect(out);
      this.say = (word) => mix.hear(word);
    }
  }
}
