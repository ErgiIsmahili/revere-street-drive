import crashesUrl from '../assets/crashes.wav?url';
import workletUrl from './city.worklet.ts?worker&url';
import { CityMix, type CityWord } from './cityVoice';
import { samplesOf } from './soundFile';

/** Seconds until it asks again for the recordings of crashes that did not come. */
const AGAIN = 20;

/** Hands on what is to be heard of the city and of crashes to where it is worked out. */
export class CitySound {
  private tell: ((word: CityWord) => void) | null = null;
  private last: CityWord | null = null;
  /** The recordings of crashes are there. */
  public recorded = false;

  constructor(ctx: AudioContext, out: AudioNode, private readonly few: boolean) {
    void this.open(ctx, out);
  }

  public say(word: CityWord): void {
    // On or off counts even while the sound thread is still on its way
    if ('on' in word) this.last = word;
    this.tell?.(word);
  }

  private async open(ctx: AudioContext, out: AudioNode): Promise<void> {
    let { few } = this;
    try {
      await ctx.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(ctx, 'city', { numberOfInputs: 0, outputChannelCount: [2] });
      node.connect(out);
      this.tell = (word) => node.port.postMessage(word);
    } catch {
      // Old browsers have no sound thread, and neither has a page without https
      few = true;
      const mix = new CityMix(ctx.sampleRate);
      const node = ctx.createScriptProcessor(2048, 0, 2);
      node.onaudioprocess = ({ outputBuffer }) => mix.fill(outputBuffer.getChannelData(0), outputBuffer.getChannelData(1));
      node.connect(out);
      this.tell = (word) => mix.hear(word);
    }
    this.tell({ few });
    if (this.last) this.tell(this.last);
    void this.fetchCrashes();
  }

  /** Until they are there, a crash is only a dull thump. */
  private async fetchCrashes(): Promise<void> {
    try {
      const response = await fetch(crashesUrl);
      if (!response.ok) throw new Error(`${response.status}`);
      this.tell?.({ reel: samplesOf(await response.arrayBuffer()) });
      this.recorded = true;
    } catch {
      window.setTimeout(() => void this.fetchCrashes(), AGAIN * 1000);
    }
  }
}
