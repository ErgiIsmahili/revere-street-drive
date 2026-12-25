/** How many unconfirmed letters are kept, and how many characters in all. Beyond that the oldest are lost. */
const MOST = 400;
const MOST_SIZE = 200_000;

/** What has to be known to carry on after the other end, or the room itself, was gone for a while. */
export interface SavedLetters {
  sent: number;
  got: number;
  kept: [number, string][];
}

/**
 * Messages that have to arrive once and in order, although the connection under them may go away at any moment
 * and take what was on its way with it. Each end numbers what it sends and keeps it until the other end says it
 * has it. On a new connection, both say what they have, and send the rest again.
 */
export class Letters {
  private readonly kept: { n: number; text: string }[] = [];
  private size = 0;
  /** The number of the last one sent, and of the last one received. */
  public sent = 0;
  public got = 0;

  constructor(saved?: SavedLetters) {
    if (!saved) return;
    this.sent = saved.sent;
    this.got = saved.got;
    for (const [n, text] of saved.kept) this.keep(n, text);
  }

  /** Numbers a message and keeps it. `write` makes the text that goes out. */
  public put(write: (n: number) => string): string {
    const text = write(++this.sent);
    this.keep(this.sent, text);
    return text;
  }

  /** Whether message `n` is new here. One that comes a second time is not. */
  public take(n: unknown): boolean {
    if (!Number.isSafeInteger(n) || (n as number) <= this.got) return false;
    this.got = n as number;
    return true;
  }

  /** The other end has everything up to number `n`. */
  public arrived(n: unknown): void {
    if (typeof n !== 'number') return;
    while (this.kept.length && this.kept[0].n <= n) this.size -= this.kept.shift()!.text.length;
  }

  /** What the other end may not have, to send again. */
  public open(): string[] {
    return this.kept.map(({ text }) => text);
  }

  public save(): SavedLetters {
    return { sent: this.sent, got: this.got, kept: this.kept.map(({ n, text }) => [n, text]) };
  }

  private keep(n: number, text: string): void {
    this.kept.push({ n, text });
    this.size += text.length;
    while (this.kept.length > MOST || this.size > MOST_SIZE) this.size -= this.kept.shift()!.text.length;
  }
}
