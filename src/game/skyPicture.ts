import type { WeatherNow } from '../net/weather';
import { skyIn, type Sky } from './atmosphere';
import { h } from './dom';
import { sunAt, sunTimes } from './sunOverRevere';
import { isGray } from './weatherLook';

/** Size of the drawing. Where there is less room, its left side is cut off, where the words are. */
const [WIDE, HIGH] = [340, 150];
/** The rooftops stand on this line, and the sun goes down behind it. */
const GROUND = 141;
/** Between these the sun goes from the east to the west, to the right of the words. */
const [EAST, WEST] = [186, 318];
const MOST_FALLS = 34;

/** Three-deckers, a steeple, the towers at the beach and the pavilion, from Broadway to the water. */
const ROOFTOPS =
  'M0 150V125H-2V122H33V125H31V150z' +
  'M38 150V133L52 122 66 133V150zM60 128V119H64V131z' +
  'M72 150V136L84 126 96 136V150z' +
  'M103 150V122H102L108 88 114 122H113V128L127 118 141 129V150z' +
  'M148 150V109H146V106H176V109H174V150zM153 106V101H157V106z' +
  'M182 150V116H180V113H210V116H208V150z' +
  'M226 150V84H229V80H243V84H246V150zM250 150V96H270V150zM256 96V91H263V96z' +
  'M274 131V128.5L292 119H314L332 128.5V131zM278 131H280.5V142H278zM289.5 131H292V142H289.5zM301.7 131H304.2V142H301.7zM314 131H316.5V142H314zM325.5 131H328V142H325.5z' +
  'M-2 141H342V151H-2z';
const POLES = 'M216.5 150V104M210 108.5H223M211.5 112H221.5';
const WIRES = 'M178 118Q197 118 216 109M216 109Q240 123 262 116M216 112.5Q240 127 262 120';
/** Lit after dark: left, top. */
const WINDOWS: [number, number][] = [[5, 129], [18, 129], [49, 134], [82, 137], [153, 114], [165, 114], [153, 126], [187, 121], [200, 132], [230, 88], [238, 94], [230, 100], [238, 112], [230, 118], [238, 130], [254, 101], [262, 107], [254, 119], [262, 125]];
const CLOUD = 'M9 30A11 11 0 0 1 11 8.5 17 17 0 0 1 42.5 5 13 13 0 0 1 66 10.5 10 10 0 0 1 66 30z';
/** Left, top, size. The first ones are there on a nice day too. */
const CLOUDS: [number, number, number][] = [[226, 26, 0.9], [118, 14, 0.7], [276, 8, 1.15], [150, 34, 1.3], [58, 4, 1.35], [206, 2, 1.55], [-14, 18, 1.4], [300, 34, 1.2]];
const MOON = 'M9 9.5A9.5 9.5 0 0 1 -2.7 -2.2 9.5 9.5 0 1 0 9 9.5z';

/** Scattered from 0 to 1, but the same every time. `k` is for another row of such numbers. */
const scatter = (i: number, k: number): number => Math.abs(Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453) % 1;

const css = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;

function draw(tag: string, look: Record<string, string | number>, ...inside: SVGElement[]): SVGElement {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(look)) el.setAttribute(k, String(v));
  el.append(...inside);
  return el;
}

/**
 * The sky over Revere's rooftops at the top of the Weather app, in the colors that the game's own sky has at that time and in that
 * weather. Only drawing: what it shows is also there in words.
 */
export class SkyPicture {
  public readonly el: HTMLElement;
  private readonly stars = draw('g', { fill: '#fff' }, ...Array.from({ length: 42 }, (_, i) => draw('circle', { cx: scatter(i, 1) * WIDE, cy: scatter(i, 2) * 104, r: 0.45 + scatter(i, 3) * 0.75, opacity: 0.35 + scatter(i, 4) * 0.65 })));
  private readonly glow = draw('circle', { r: 46, fill: 'url(#wx-glow)' });
  private readonly disc = draw('circle', { r: 11 });
  private readonly sun = draw('g', {}, this.glow, this.disc);
  private readonly moon = draw('path', { d: MOON, fill: '#e8eefb', transform: 'translate(292 34)' });
  private readonly clouds = CLOUDS.map(([x, y, size], i) => draw('g', { class: `wx-cloud${i % 2 ? ' slow' : ''}` }, draw('path', { d: CLOUD, transform: `translate(${x} ${y}) scale(${size})` })));
  private readonly snow = draw('path', { d: ROOFTOPS, fill: '#f3f7fb', transform: 'translate(0 -2.6)' });
  private readonly windows = draw('g', { fill: '#ffd98a' }, ...WINDOWS.map(([x, y]) => draw('rect', { x, y, width: 4, height: 5 })));
  private readonly mist = h('div', { class: 'wx-mist' }, h('i'), h('i'), h('i'));
  private readonly falls: HTMLElement[];

  constructor() {
    const fade = draw('radialGradient', { id: 'wx-glow' }, draw('stop', { offset: '0.2', 'stop-color': '#fff3cf', 'stop-opacity': 0.85 }), draw('stop', { offset: '1', 'stop-color': '#ffd58a', 'stop-opacity': 0 }));
    const picture = draw(
      'svg',
      { viewBox: `0 0 ${WIDE} ${HIGH}`, preserveAspectRatio: 'xMaxYMax slice' },
      draw('defs', {}, fade),
      ...[this.stars, this.sun, this.moon, ...this.clouds, this.snow],
      draw('path', { d: ROOFTOPS, class: 'wx-roofs' }),
      draw('path', { d: `${POLES}${WIRES}`, class: 'wx-wires' }),
      this.windows
    );
    this.falls = Array.from({ length: MOST_FALLS }, (_, i) => h('i', { style: `left: ${((i * 100) / MOST_FALLS + scatter(i, 5) * 5 - 2).toFixed(1)}%; --late: ${(-scatter(i, 6)).toFixed(3)}; --size: ${(0.7 + scatter(i, 7) * 0.6).toFixed(2)}` }));
    this.el = h('div', { class: 'wx-sky', aria: { hidden: 'true' } }, picture, this.mist, h('div', { class: 'wx-fall' }, ...this.falls));
  }

  /** `hour` is what the clock shows, which says where the sun stands. */
  public show(sky: Sky, hour: number, now: WeatherNow): void {
    const { look } = sky;
    const seen = skyIn(sky, now.kind);
    const closed = isGray(now.kind);
    const night = look.nightFactor;
    this.el.style.background = `linear-gradient(${css(seen.skyTop)}, ${css(seen.skyMid)} 55%, ${css(seen.skyHorizon)} 94%)`;
    this.el.dataset.falls = now.kind;

    const { rise, set } = sunTimes();
    const { height } = sunAt(hour);
    const along = Math.max(-0.06, Math.min(1.06, (hour - rise) / (set - rise)));
    const y = GROUND - 9 - Math.min(height, 44) * 2.4;
    this.sun.setAttribute('transform', `translate(${EAST + (WEST - EAST) * along} ${y})`);
    this.sun.setAttribute('opacity', String(closed || height < -9 ? 0 : now.kind === 'mist' ? 0.45 : 1));
    this.disc.setAttribute('fill', height > 12 ? '#fff6d8' : height > 4 ? '#ffe2a0' : '#ffb15e');
    this.moon.setAttribute('opacity', String(closed ? 0 : now.kind === 'mist' ? night * 0.5 : night));
    this.stars.setAttribute('opacity', String(closed ? 0 : now.kind === 'mist' ? night * 0.25 : night));

    const count = closed ? CLOUDS.length : Math.round(now.clouds * 6);
    this.clouds.forEach((cloud, i) => {
      cloud.setAttribute('fill', css(seen.cloudColor));
      cloud.setAttribute('opacity', String(i >= count ? 0 : closed ? 0.62 - (i % 3) * 0.12 : 0.88));
    });
    this.snow.setAttribute('opacity', String(now.lying > 0.15 ? 0.45 + 0.55 * now.lying : 0));
    this.windows.setAttribute('opacity', String(look.lamps));

    const falling = now.kind === 'rain' || now.kind === 'snow' ? 0.35 + 0.65 * now.amount : 0;
    this.falls.forEach((drop, i) => drop.classList.toggle('hidden', scatter(i, 8) >= falling));
    this.mist.classList.toggle('hidden', now.kind !== 'mist');
  }
}
