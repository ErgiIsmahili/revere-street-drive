import { CityMix, type CityWord } from './cityVoice';

// Only known on the sound thread, where this runs
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  public readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

/** Works out the city and the crashes away from the game, like engine.worklet.ts does for the engine. */
class CityProcessor extends AudioWorkletProcessor {
  private readonly mix = new CityMix(sampleRate);

  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<CityWord>) => this.mix.hear(data);
  }

  public process(_: Float32Array[][], [out]: Float32Array[][]): boolean {
    this.mix.fill(out[0], out[1] ?? out[0]);
    return true;
  }
}

registerProcessor('city', CityProcessor);
