import { EngineMix, type Word } from './engineVoice';

// Only known on the sound thread, where this runs
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  public readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

/** Works out the sound of the engine away from the game, so that a slow frame never makes it stutter. */
class EngineProcessor extends AudioWorkletProcessor {
  private readonly mix = new EngineMix(sampleRate);

  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<Word>) => this.mix.hear(data);
  }

  public process(_: Float32Array[][], [out]: Float32Array[][]): boolean {
    this.mix.fill(out[0], out[1] ?? out[0]);
    return true;
  }
}

registerProcessor('engine', EngineProcessor);
