import '../styles/phone.css';
import { h, icon } from './dom';
import { setText } from './frameSavers';
import { isShortcut, isTyping } from './inputManager';

const CHEVRON = 'M15 5l-7 7 7 7';
const HANDSET = 'M8 2.5h8a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2zM10.5 18.5h3';

/** One app on the player's phone. */
export interface PhoneAppInfo {
  id: string;
  name: string;
  /** SVG path on a 24 x 24 grid, drawn as an outline. */
  icon: string;
  /** Background of its icon. Any CSS background. */
  color: string;
  /** Lower comes first. */
  order: number;
  /** Called each time the app comes up, to bring its page up to date. */
  onOpen?: () => void;
  /** Opens something else instead of a page on the phone, such as the GPS map. */
  instead?: () => void;
}

export interface PhoneApp {
  /** The app's page. Put anything in it. It scrolls by itself. */
  readonly page: HTMLElement;
  readonly showing: boolean;
  open(): void;
  /** A short mark on its icon, such as "2" or "!". Null takes it off. */
  badge(text: string | null): void;
  /** A few letters under the drawing on its icon that are no news, such as the temperature. */
  tag(text: string | null): void;
}

/**
 * The phone in the player's hand, where the parts of the game that need a page of their own live. It opens
 * with its button or the Tab key. The game goes on behind it.
 */
export class Phone {
  private readonly button: HTMLButtonElement;
  private readonly dot: HTMLSpanElement;
  private readonly shell: HTMLElement;
  private readonly home: HTMLElement;
  private readonly title: HTMLElement;
  private readonly back: HTMLButtonElement;
  private readonly clock: HTMLElement;
  private readonly signal: HTMLElement;
  private readonly apps = new Map<string, { info: PhoneAppInfo; page: HTMLElement; tile: HTMLButtonElement; mark: HTMLElement }>();
  private current: string | null = null;

  constructor() {
    this.dot = h('span', { class: 'phone-dot hidden' });
    this.button = h(
      'button',
      { id: 'btn-phone', class: 'phone-button hidden', title: 'Phone (Tab)', aria: { label: 'Open your phone' }, on: { click: () => this.toggle() } },
      icon(HANDSET, 24),
      this.dot
    );
    this.clock = h('span', { class: 'phone-clock' });
    this.signal = h('span', { class: 'phone-signal' });
    this.back = h('button', { class: 'phone-back', aria: { label: 'Back' }, on: { click: () => this.show(null) } }, icon(CHEVRON, 20));
    this.title = h('h2', { class: 'phone-title' });
    this.home = h('div', { class: 'phone-home' });
    this.shell = h(
      'section',
      { id: 'phone', class: 'phone hidden', aria: { label: 'Your phone' } },
      h('div', { class: 'phone-status' }, this.clock, this.signal),
      h(
        'header',
        { class: 'phone-head' },
        this.back,
        this.title,
        h('button', { class: 'phone-close', aria: { label: 'Put the phone away' }, on: { click: () => this.close() } }, '×')
      ),
      this.home
    );
    document.getElementById('app')!.append(this.button, this.shell);
    window.addEventListener('keydown', (e) => {
      if (e.repeat || isShortcut(e) || !this.ready) return;
      if (e.code === 'Tab' && !isTyping(e)) {
        e.preventDefault();
        this.toggle();
      } else if (e.code === 'Escape' && this.isOpen) this.close();
    });
    for (const id of ['btn-fast-travel', 'btn-settings', 'btn-gps']) document.getElementById(id)?.addEventListener('click', () => this.close());
  }

  /** Adds an app and returns its page. */
  public add(info: PhoneAppInfo): PhoneApp {
    const page = h('div', { class: 'phone-page hidden', data: { app: info.id } });
    const mark = h('span', { class: 'phone-badge hidden' });
    const tag = h('span', { class: 'phone-tag hidden' });
    const tile = h(
      'button',
      { class: 'phone-app', data: { app: info.id }, on: { click: () => this.open(info.id) } },
      h('span', { class: 'phone-icon', style: `background: ${info.color}` }, icon(info.icon, 26), tag, mark),
      h('span', { class: 'phone-name' }, info.name)
    );
    this.apps.set(info.id, { info, page, tile, mark });
    this.home.replaceChildren(...[...this.apps.values()].sort((a, b) => a.info.order - b.info.order).map((a) => a.tile));
    this.shell.append(page);
    const phone = this;
    return {
      page,
      get showing() {
        return phone.isOpen && phone.current === info.id;
      },
      open: () => this.open(info.id),
      badge: (text) => {
        mark.textContent = text ?? '';
        mark.classList.toggle('hidden', !text);
        this.dot.classList.toggle('hidden', ![...this.apps.values()].some((a) => a.mark.textContent));
      },
      tag: (text) => {
        setText(tag, text ?? '');
        tag.classList.toggle('hidden', !text);
      },
    };
  }

  public get isOpen(): boolean {
    return !this.shell.classList.contains('hidden');
  }

  /** Opens the phone, on an app's page or on the home screen. */
  public open(app: string | null = null): void {
    const info = app ? this.apps.get(app)?.info : null;
    if (info?.instead) {
      this.close();
      info.instead();
      return;
    }
    for (const id of ['travel-panel', 'gps-panel']) document.getElementById(id)?.classList.add('hidden');
    this.clock.textContent = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    this.shell.classList.remove('hidden');
    this.button.classList.add('active');
    this.show(app);
  }

  public close(): void {
    this.shell.classList.add('hidden');
    this.button.classList.remove('active');
  }

  public toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  /** It can be taken out: the game is on screen, and nothing covers it. */
  public get ready(): boolean {
    return !this.button.classList.contains('hidden');
  }

  /** The button appears once the game is on screen. */
  public setButtonVisible(visible: boolean): void {
    this.button.classList.toggle('hidden', !visible);
  }

  /** Shakes in the hand, as with a new message. */
  public buzz(): void {
    this.button.classList.remove('buzz');
    void this.button.offsetWidth;
    this.button.classList.add('buzz');
  }

  /** A few words at the top right of the screen, such as the room's code. */
  public setSignal(text: string): void {
    this.signal.textContent = text;
  }

  private show(app: string | null): void {
    this.current = app;
    this.home.classList.toggle('hidden', app !== null);
    this.back.classList.toggle('hidden', app === null);
    this.title.textContent = app ? this.apps.get(app)!.info.name : 'Phone';
    for (const [id, a] of this.apps) a.page.classList.toggle('hidden', id !== app);
    if (app) this.apps.get(app)!.info.onOpen?.();
  }
}
