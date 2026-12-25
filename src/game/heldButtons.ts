/**
 * Buttons on the screen that do something for as long as they are held, for the games at the courts. A phone may draw
 * only 25 pictures a second, so when a button changed is noted by the clock and not by the picture, and a tap between
 * two pictures still counts.
 */
export class HeldButtons<Key extends string> {
  /** When one of them last went down or up, by the clock of performance.now() (ms). */
  public changedAt = -Infinity;
  private readonly down = new Set<Key>();
  /** Went down since the game last looked. */
  private readonly fresh = new Set<Key>();

  constructor(private readonly buttons: Readonly<Record<Key, HTMLElement>>) {
    for (const key of this.names) this.listen(key);
  }

  private get names(): Key[] {
    return Object.keys(this.buttons) as Key[];
  }

  /** Whether it is held, or was tapped since looked() was last called. */
  public has(key: Key): boolean {
    return this.down.has(key) || this.fresh.has(key);
  }

  /** The game has seen what is pressed. Call once a frame. */
  public looked(): void {
    this.fresh.clear();
  }

  public letGo(): void {
    this.down.clear();
    this.fresh.clear();
    for (const key of this.names) this.buttons[key].classList.remove('pressed');
  }

  private listen(key: Key): void {
    const el = this.buttons[key];
    const set = (e: PointerEvent, on: boolean): void => {
      e.preventDefault();
      if (this.down.has(key) === on) return;
      this.changedAt = e.timeStamp;
      if (on) {
        this.down.add(key);
        this.fresh.add(key);
      } else this.down.delete(key);
      el.classList.toggle('pressed', on);
    };
    el.addEventListener('pointerdown', (e) => {
      set(e, true);
      // Not every browser can keep a touch that slides off the button
      try {
        el.setPointerCapture(e.pointerId);
      } catch {}
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(end, (e) => set(e, false));
  }
}
