import workletUrl from './engine.worklet.ts?worker&url';
import { EngineMix, type Word } from './engineVoice';
import type { Engine } from './engines';
import type { Revs } from './gearbox';

/** The engine of the vehicle the player is in. */
export class EngineSound {
  private say: ((word: Word) => void) | null = null;
  private engine: Engine | null = null;
  private runs = false;
  /** It was switched off, so it needs the starter to come back. */
  private off = false;

  constructor(private readonly ctx: AudioContext, private readonly out: AudioNode) {
    void this.open();
  }

  /** Call each frame while somebody drives. */
  public drive(engine: Engine, { rpm, load, gear }: Revs, nitro: boolean): void {
    if (!this.say) return;
    if (engine !== this.engine) {
      this.engine = engine;
      this.runs = false;
      this.say({ engine });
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
