/*
 * The loading screen: the map of Revere lights up, the camera drops onto Shawmut Street, and the
 * street builds itself while the real loading finishes. There is a day, a sunset and a night version,
 * picked by where the sun is over Revere right now, or by what the player set the clock to. The game then starts at that time of day.
 *
 * Players who come back carry on where they left off, so for them the camera drops onto that street instead.
 * There is no clip of every street in the city: place.js draws theirs, with their car, before the film starts.
 * Try any spot with ?place=x,z,heading.
 *
 * The clips are as wide as a computer screen. On a phone held upright the game looks further up and down, so there
 * place.js draws Shawmut Street as well, and only the last picture is a photo from the game (*-street-tall.webp).
 * Either way the last picture has to line up with the first one of the game: scripts/film-pictures.py shows both.
 *
 * Building the city keeps the page too busy to animate anything, so nothing that moves here depends on
 * it. The film is one clip, and the percent, the bar and the sweep are handed to the browser as finished
 * animations, which it plays by itself. Whenever the page has a moment, their speed is adjusted so that
 * they finish together with the loading. How long that takes is remembered from the last visit.
 *
 * This is a plain script in index.html, not part of the game's code, so it starts before the game has
 * finished downloading. Test a version with ?time=day, ?time=sunset or ?time=night. ?film=stills shows
 * the version without the clip, which players get when their phone blocks video or the last visit ran
 * out of memory.
 *
 * The clips were filmed in the game itself on 24 December 2026. The drop follows the game's own camera to
 * exactly where the car starts (START_SPOT in src/main.ts), so if that moves, the clips need filming again.
 * The last second of the drop and the last picture (*-street.webp) show the car everybody starts with, the
 * first of STARTERS in src/data/vehicles.ts, so if that changes, they need its picture instead.
 * scripts/street-pictures.py takes the last pictures again.
 * Talks to src/main.ts through window.revereLoading.
 */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const overlay = $('loading-overlay');
  const status = $('loading-status');
  const base = $('film-base');
  const film = $('film-clip');
  const street = $('film-street');
  const skip = $('film-skip');
  /** What the finished picture slides into, and that picture. Another place brings its own. */
  let [build, finished] = [$('film-build'), street];
  const params = new URLSearchParams(location.search);
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

  /** Where the sun is over Revere: 'day', 'golden' (within about an hour of sunrise or sunset) or 'night'. */
  function sunOverRevere(now) {
    const rad = Math.PI / 180;
    const lat = 42.41 * rad;
    const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
    const start = Date.UTC(now.getUTCFullYear(), 0, 1);
    const g = ((2 * Math.PI) / 365) * ((now.getTime() - start) / 864e5 - 0.5);
    const equation =
      229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    const tilt =
      0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) -
      0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    const halfDay = (4 * Math.acos(Math.cos(90.833 * rad) / (Math.cos(lat) * Math.cos(tilt)) - Math.tan(lat) * Math.tan(tilt))) / rad;
    const noon = 720 + 4 * 70.995 - equation;
    const fromNoon = Math.abs(((minutes - noon + 720 + 1440) % 1440) - 720);
    return fromNoon < halfDay - 60 ? 'day' : fromNoon < halfDay + 30 ? 'golden' : 'night';
  }

  /**
   * Players from the game's first address bring what it kept in their browser there (moved/index.html). It is only used
   * where nobody has played yet, and only from there: anybody can write a link. This is the first script of the page, so
   * everything else finds it as if it had always been here.
   */
  function comeAlong() {
    const moved = /^#moved=([\w-]+)$/.exec(location.hash);
    if (!moved) return;
    history.replaceState(null, '', location.pathname + location.search);
    try {
      if (new URL(document.referrer).origin !== 'https://ergiismahili.github.io') return;
      const here = read('revere_player');
      if (here && here.intro !== 'new') return;
      const bytes = Uint8Array.from(atob(moved[1].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
      const kept = JSON.parse(new TextDecoder().decode(bytes));
      for (const [key, value] of Object.entries(kept)) if (/^revere_\w+$/.test(key) && typeof value === 'string') localStorage.setItem(key, value);
    } catch {
      // Then they start new here. The first address still has everything
    }
  }

  const read = (key) => {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null');
    } catch {
      return null;
    }
  };

  comeAlong();

  const testing = ['1', 'true'].includes(params.get('bench'));
  const times = { __proto__: null, day: 'day', sunset: 'golden', sunrise: 'golden', golden: 'golden', night: 'night' };
  const asked = times[params.get('time') || ''];
  /** What the player last chose themselves (see src/game/timeControl.ts), for as long as it feels like the same day. */
  const chosen = read('revere_time');
  const kept = chosen && Date.now() - chosen.at < 12 * 36e5 && times[chosen.time];
  const timeOfDay = asked || (testing ? 'day' : kept || sunOverRevere(new Date()));
  const look = timeOfDay === 'golden' ? 'sunset' : timeOfDay;
  const file = (name) => `./loading/${look}-${name}`;
  overlay.dataset.look = look;

  /** The last visit to this phone ended in a crash (see src/game/phoneMode.ts): keep it light. */
  const boot = read('revere_phone_boot');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || !overlay.animate;
  let stills = calm || params.get('film') === 'stills' || Boolean(boot && (boot.loading || boot.crashes > 0));

  let ready = false;
  let gone = false;
  let closed = false;

  // ---- What is on screen when. Times are seconds of film, before any speeding up or slowing down. ----

  /** Length of the clip, and how far it carries the bar. */
  const CLIP = 6.87;
  const CLIP_PERCENT = 62;
  /** The bar gets here when loading should be done, and only creeps on until it is. */
  const NEARLY = 96;
  const CREEP = 30;

  /** After the clip: from which time and percent the street builds, to which percent, taking how long. */
  let sweep = { at: CLIP, from: CLIP_PERCENT, to: NEARLY, takes: 4 };

  function percentAt(t) {
    if (t <= sweep.at) return sweep.at <= CLIP ? (CLIP_PERCENT * t) / CLIP : sweep.from;
    const x = clamp((t - sweep.at) / sweep.takes, 0, 1);
    const eased = sweep.to === 100 ? x * x * (3 - 2 * x) : 1 - Math.pow(1 - x, 1.6);
    const past = clamp((t - sweep.at - sweep.takes) / CREEP, 0, 1);
    return sweep.from + (sweep.to - sweep.from) * eased + (sweep.to === 100 ? 0 : 3 * past);
  }
  const builtAt = (t) => clamp((percentAt(t) - CLIP_PERCENT) / (100 - CLIP_PERCENT), 0, 1);
  const endOf = () => sweep.at + sweep.takes + (sweep.to === 100 ? 0.05 : CREEP);

  /** Set when the film goes somewhere other than Shawmut Street: its pictures, and how they move. */
  let place = null;
  let playing = [];
  let rate = 1;
  let clock = { real: 0, film: 0 };
  let running = false;
  /** The place is still being drawn, and starts the film itself once it is there. */
  let drawing = false;
  /** When the film was stopped for a question, and how long all questions took. */
  let heldSince = 0;
  let heldFor = 0;
  /** Seconds since the page opened, without the time that loading stood still. */
  const waited = () => (performance.now() - heldFor) / 1000;
  const time = () => (running ? clock.film + ((performance.now() - clock.real) / 1000) * rate : clock.film);

  /** Hands the browser everything that moves from now on. */
  function play() {
    if (calm) return;
    const now = time();
    const end = endOf();
    const old = playing;
    playing = [];
    const add = (el, frames) => {
      const a = el.animate(
        frames.map(([t, style]) => ({ ...style, offset: clamp(t / end, 0, 1) })),
        { duration: end * 1000, fill: 'both' }
      );
      a.currentTime = now * 1000;
      a.playbackRate = rate;
      playing.push(a);
    };
    // The bar and the sweep, as straight pieces short enough to look like curves
    const times = [0, Math.min(CLIP, sweep.at)];
    for (let k = 0; k <= 32; k++) times.push(sweep.at + (sweep.takes * k) / 32);
    times.push(end);
    add($('loading-bar'), times.map((t) => [t, { transform: `scaleX(${(percentAt(t) / 100).toFixed(5)})` }]));
    add(build, times.map((t) => [t, { transform: `translateX(${((builtAt(t) - 1) * 100).toFixed(3)}%)` }]));
    add(finished, times.map((t) => [t, { transform: `translateX(${((1 - builtAt(t)) * 100).toFixed(3)}%)` }]));
    // The percent is two rolls of digits. Each change is two frames a hair apart.
    const digits = (of) => {
      let last = of(Math.floor(percentAt(0) + 0.02));
      const frames = [[0, { transform: `translateY(${-last}em)` }]];
      for (let t = 0; t <= end; t += 1 / 90) {
        const n = of(Math.floor(percentAt(t) + 0.02));
        if (n === last) continue;
        frames.push([t - 0.0005, { transform: `translateY(${-last}em)` }], [t, { transform: `translateY(${-n}em)` }]);
        last = n;
      }
      frames.push([end, { transform: `translateY(${-last}em)` }]);
      return frames;
    };
    add($('film-tens'), digits((n) => Math.floor(n / 10)));
    add($('film-units'), digits((n) => n % 10));
    // Names on the map, and the place under the title
    const fade = (from, to, until) => {
      const frames = [[0, { opacity: 0 }], [from, { opacity: 0 }], [to, { opacity: 1 }]];
      if (until) frames.push([until, { opacity: 1 }], [until + 0.25, { opacity: 0 }]);
      frames.push([end, { opacity: until ? 0 : 1 }]);
      return frames;
    };
    overlay.querySelectorAll(place ? '.film-flight .film-label' : '.film-stage .film-label').forEach((el, i) => add(el, fade(1.5 + i * 0.22, 2 + i * 0.22, stills && !place ? CLIP - 0.4 : 3.15)));
    if (place) for (const [el, frames] of place.moves) add(el, [...frames, [end, frames[frames.length - 1][1]]]);
    add($('film-place'), [[0, { opacity: 1 }], [5, { opacity: 1 }], [5.25, { opacity: 0 }], [end, { opacity: 0 }]]);
    add($('film-arrived'), fade(5.25, 5.5));
    for (const a of old) a.cancel();
  }

  function setRate(to) {
    if (Math.abs(to - rate) < 0.02) return;
    clock = { real: performance.now(), film: time() };
    rate = to;
    film.playbackRate = to;
    for (const a of playing) {
      if (a.updatePlaybackRate) a.updatePlaybackRate(to);
      else a.playbackRate = to;
    }
  }

  // ---- Keeping pace with the real loading ----

  const isPhone = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1;
  const memory = read('revere_load');
  /** What share of the wait has passed when loading reports each percent. The last visit knows better. */
  const usual = [[0, 0], [16, 0.1], [24, 0.14], [38, 0.25], [48, 0.3], [60, 0.42], [72, 0.5], [80, 0.58], [90, 0.68], [94, 0.72], [100, 0.76]];
  const marks = memory && Array.isArray(memory.marks) && memory.marks.length > 3 ? memory.marks : usual;
  /** How many seconds after opening the page the game should be ready. */
  let expected = clamp((memory && memory.total) || (isPhone ? 15 : 8), 3, 60);
  const seen = [[0, 0]];

  function shareAt(pct) {
    for (let k = 1; k < marks.length; k++) {
      const [p0, s0] = marks[k - 1];
      const [p1, s1] = marks[k];
      if (pct <= p1) return s0 + ((s1 - s0) * (pct - p0)) / Math.max(0.01, p1 - p0);
    }
    return marks[marks.length - 1][1];
  }

  /** Sets the speed of the film and the length of the sweep so that both end when loading should. */
  function keepPace() {
    if (!running || ready || calm) return;
    const now = time();
    const left = Math.max(0.5, expected - waited());
    if (now < CLIP - 0.3) {
      setRate(clamp((CLIP - now) / Math.max(0.4, left - expected * 0.36), 0.72, 1.3));
      const takes = Math.max(1.6, (left - (CLIP - now) / rate) * rate);
      if (Math.abs(takes - sweep.takes) > 0.4) {
        sweep = { at: CLIP, from: CLIP_PERCENT, to: NEARLY, takes };
        play();
      }
    } else if (now > CLIP) {
      // Go on from here, at the speed that would now be right
      const from = percentAt(now);
      const planned = (sweep.at + sweep.takes - now) / rate;
      if (from < NEARLY - 4 && (left > planned * 1.35 + 0.5 || left < planned * 0.65 - 0.5)) {
        sweep = { at: now, from, to: NEARLY, takes: left * rate };
        play();
      }
    }
  }

  // ---- Telling the story ----

  let held = '';
  let raf = 0;
  let settle = () => {};
  let clipIn = () => {};
  const steps = [[0, 'Starting up…']];
  const settled = new Promise((resolve) => (settle = resolve));
  const clipReady = new Promise((resolve) => (clipIn = resolve));

  function write(message) {
    if (status.textContent !== message) status.textContent = message;
  }

  /** The whole clip has arrived, and is playing. */
  function checkClip() {
    const b = film.buffered;
    if (running && b.length && b.end(b.length - 1) >= film.duration - 0.2) clipIn();
  }

  function begin() {
    if (running || closed || heldSince) return;
    clock = { real: performance.now(), film: stills ? 0 : film.currentTime };
    running = true;
    play();
    keepPace();
    checkClip();
  }

  function toStills() {
    if (stills || running) return;
    stills = true;
    base.src = file('map.webp');
    film.hidden = true;
    clipIn();
    begin();
  }

  /** The game is ready: build the rest of the street, then fade into it. */
  function wrapUp() {
    const now = time();
    if (!running) return leave();
    if (calm) return void setTimeout(leave, 400);
    if (now < CLIP) {
      setRate(1.35);
      sweep = { at: CLIP, from: CLIP_PERCENT, to: 100, takes: 1.2 };
    } else {
      const from = percentAt(now);
      setRate(1);
      sweep = { at: now, from, to: 100, takes: clamp((100 - from) / 34, 0.45, 1) };
    }
    play();
    setTimeout(leave, ((endOf() - now) / rate) * 1000 + 120);
  }

  /** Fades the loading screen into the running game. */
  function leave() {
    if (gone || closed) return;
    gone = true;
    skip.classList.add('hidden');
    settle();
    // Let the game draw a picture or two underneath first
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        overlay.dataset.phase = 'out';
        setTimeout(close, 750);
      })
    );
  }

  function close() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    overlay.classList.add('hidden');
    removeEventListener('keydown', skipNow);
    for (const a of playing) a.cancel();
    film.pause();
    film.removeAttribute('src');
    film.load();
    for (const i of [base, street]) i.removeAttribute('src');
    place?.flight.remove();
    settle();
    clipIn();
  }

  function skipNow() {
    if (ready) leave();
  }

  function step() {
    if (closed) return;
    raf = requestAnimationFrame(step);
    if (!running) return;
    const now = time();
    if (!stills && now < CLIP - 0.2 && !film.ended && Math.abs(film.currentTime - now) > 0.15) {
      // The clip had to wait for its download. Everything else waits with it.
      clock = { real: performance.now(), film: film.currentTime };
      for (const a of playing) a.currentTime = film.currentTime * 1000;
    }
    const pct = calm ? steps[steps.length - 1][0] : percentAt(now);
    write(held || steps.filter((s) => pct >= s[0] - 0.5).pop()[1]);
  }

  window.revereLoading = {
    /** 'day', 'golden' or 'night': the time of day the game should start at. */
    timeOfDay,
    /** Settles once the clip is here and playing, so that building the city cannot interrupt its download. */
    clipReady,
    /** Real loading progress from 0 to 100, and what is being built. */
    progress(pct, message) {
      held = '';
      if (message && steps[steps.length - 1][1] !== message) steps.push([pct, message]);
      if (testing) return write(message);
      const now = waited();
      seen.push([pct, now]);
      const share = shareAt(pct);
      // The further along, the more this visit counts and the less the guess it started from
      if (share > 0.05) expected += (clamp(now / share, 2, 90) - expected) * Math.min(1, share * 1.4);
      if (calm) {
        if (pct >= 90) build.style.transform = finished.style.transform = 'none';
        $('film-tens').style.transform = `translateY(${-Math.floor(pct / 10)}em)`;
        $('film-units').style.transform = `translateY(${-(Math.floor(pct) % 10)}em)`;
        $('loading-bar').style.transform = `scaleX(${pct / 100})`;
      } else keepPace();
    },
    /** Shows a message until the next progress. */
    say(message) {
      held = message;
      write(message);
    },
    /** Stops the film while the player has a question to answer, and goes on from there. */
    hold(on) {
      if (closed || on === Boolean(heldSince)) return;
      if (on) {
        clock.film = time();
        running = false;
        heldSince = performance.now();
        film.pause();
        for (const a of playing) a.pause();
        return;
      }
      heldFor += performance.now() - heldSince;
      heldSince = 0;
      if (testing || drawing) return;
      const goOn = () => {
        if (playing.length === 0 || (!stills && !film.ended)) return begin();
        clock.real = performance.now();
        running = true;
        for (const a of playing) a.play();
      };
      if (stills || film.ended) goOn();
      else film.play().then(goOn, toStills);
    },
    /** The game is on screen underneath. Settles when the loading screen starts to fade into it. */
    finish() {
      if (testing) close();
      if (!ready) {
        ready = true;
        const total = waited();
        try {
          // Not when the page sat in a background tab, where loading crawls
          if (!testing && total < 60 && !wasHidden) {
            const learned = seen.map(([p, t]) => [p, +(t / total).toFixed(3)]);
            localStorage.setItem('revere_load', JSON.stringify({ total: +total.toFixed(1), marks: learned }));
          }
        } catch {
          // Private browsing: the next visit starts from the usual pace
        }
        if (!closed) {
          skip.classList.remove('hidden');
          wrapUp();
        }
      }
      return settled;
    },
    /** True while the film hides the game, so the game need not draw. */
    get hidesGame() {
      return !closed && !gone;
    },
    close,
  };

  // ---- Any other street in the city ----

  /** Where the clips land: Shawmut Street. */
  const START = { x: 120, z: 398, heading: 1.95 };
  /**
   * The maps of the whole city (*-city.webp): their size, how many pixels a meter has, and where the middle of the
   * city is. The clips and the other maps only show the 720 rows from `top` on, which leaves out both ends of it.
   */
  const MAP = { wide: 1536, high: 898, top: 111, shown: 720, scale: 0.139118, x: 872.573, y: 449.352 };
  /** The camera leaves the map and arrives in the street at these times. */
  const [LIFT, LAND] = [3, 5.95];
  /** The drawing from above: how many meters it shows, in how many points. */
  const PLAN = { meters: 440, size: 1200 };
  const smooth = (x) => clamp(x, 0, 1) ** 2 * (3 - 2 * clamp(x, 0, 1));
  const between = (a, b, t) => a + (b - a) * t;

  /** The photos of Shawmut Street for tall screens: degrees from bottom to top. See scripts/street-pictures.py. */
  const PHOTO = { angle: 76 };

  /** Where the game will put the player and in what, unless a clip shows just that. See Profile in src/game/profile.ts. */
  function elsewhere() {
    const [x, z, heading] = (params.get('place') || '').split(',').map(Number);
    if ([x, z, heading].every(Number.isFinite)) return { spot: { x, z, heading }, vehicle: 'camry' };
    const save = read('revere_player') || {};
    const { car: vehicle = 'camry', paint = null } = save.vehicle || {};
    const saved = save.spot && [save.spot.x, save.spot.z, save.spot.heading].every(Number.isFinite);
    const spot = saved ? save.spot : START;
    const filmed = Math.hypot(spot.x - START.x, spot.z - START.z) < 0.5 && Math.cos(spot.heading - START.heading) > 0.9995 && vehicle === 'camry' && paint === null;
    if (filmed && innerWidth >= innerHeight) return null;
    return { spot, vehicle, paint, filmed };
  }

  /** Has the place drawn, away from the page, which stays free to answer. */
  function drawPlace(job) {
    return new Promise((resolve, reject) => {
      const worker = new Worker('./loading/place.js');
      const late = setTimeout(() => reject(new Error('Too slow')), 7000);
      const over = () => {
        clearTimeout(late);
        worker.terminate();
      };
      worker.onmessage = ({ data }) => {
        over();
        if (data.failed) reject(new Error(data.failed));
        else resolve(data);
      };
      worker.onerror = () => {
        over();
        reject(new Error('The drawing could not start'));
      };
      worker.postMessage(job);
    });
  }

  /** The pictures and the way the camera takes past them. */
  function setPlace(job, drawn, map, photo) {
    const [w, h] = [innerWidth, innerHeight];
    const { eye, target, fov, y } = drawn;
    const flight = document.createElement('div');
    flight.className = 'film-flight';
    flight.setAttribute('aria-hidden', 'true');
    const put = (el, name) => {
      el.className = name;
      flight.append(el);
      return el;
    };
    const paint = (pixels, wide, high, name) => {
      const canvas = document.createElement('canvas');
      canvas.width = wide;
      canvas.height = high;
      canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer), wide, high), 0, 0);
      canvas.className = name;
      return canvas;
    };
    put(map, 'flight-map');
    const ring = put(document.createElement('div'), 'flight-ring');

    // The map as the clips show it, moved over if the place would be out of sight on a narrow screen
    const zoom = Math.max(h, w / (MAP.wide / MAP.shown)) / MAP.shown;
    const [px, py] = [job.spot.x * MAP.scale + MAP.x, job.spot.z * MAP.scale + MAP.y];
    const room = Math.max(0, (MAP.wide * zoom - w) / 2);
    const level = MAP.top + MAP.shown / 2;
    const [ox, oy] = [(px - MAP.wide / 2) * zoom + w / 2, (py - level) * zoom + h / 2];
    const mid = [
      MAP.wide / 2 - clamp(clamp(ox, w * 0.2, w * 0.8) - ox, -room, room) / zoom,
      level - clamp(clamp(oy, h * 0.1, h * 0.7) - oy, (level + (h * 0.36) / zoom - MAP.high) * zoom, (level - (h * 0.5) / zoom) * zoom) / zoom,
    ];
    for (const label of overlay.querySelectorAll('.film-stage .film-label')) {
      const own = put(label.cloneNode(true), 'film-label');
      own.style.left = `${(((parseFloat(label.style.left) / 100) * MAP.wide - mid[0]) * zoom + w / 2).toFixed(1)}px`;
      own.style.top = `${((MAP.top + (parseFloat(label.style.top) / 100) * MAP.shown - mid[1]) * zoom + h / 2).toFixed(1)}px`;
    }
    const plan = flight.appendChild(paint(drawn.plan, PLAN.size, PLAN.size, 'flight-plan'));
    const pin = put(document.createElement('div'), 'film-pin');
    const line = flight.appendChild(paint(drawn.line, job.width, job.height, 'film-fill flight-line'));
    build = put(document.createElement('div'), 'film-fill film-build');
    if (photo) {
      finished = put(document.createElement('div'), 'film-fill');
      build.append(finished);
      photo.className = 'film-photo';
      photo.style.height = `${((h * Math.tan((PHOTO.angle * Math.PI) / 360)) / Math.tan((fov * Math.PI) / 360)).toFixed(1)}px`;
      finished.append(photo);
    } else finished = build.appendChild(paint(drawn.color, job.width, job.height, 'film-fill'));

    // One camera all the way: straight above the map at first, behind the car at last
    const focal = h / 2 / Math.tan((fov * Math.PI) / 360);
    const reach = Math.hypot(target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]);
    const tilt = Math.asin((eye[1] - target[1]) / reach);
    const high = focal / (MAP.scale * zoom);
    const turn = Math.atan2(Math.sin(job.spot.heading), Math.cos(job.spot.heading));
    const start = [(mid[0] - MAP.x) / MAP.scale - job.spot.x, (mid[1] - MAP.y) / MAP.scale - job.spot.z];
    const cameraAt = (s) => {
      const close = smooth(s);
      const away = high * (reach / high) ** close;
      const down = smooth((s - 0.46) / 0.54);
      const p = between(Math.PI / 2, tilt, down);
      const a = turn * smooth((s - 0.25) / 0.62);
      const drift = (away / high) * (1 - close);
      const at = [job.spot.x + start[0] * drift + (target[0] - job.spot.x) * down, between(y, target[1], down), job.spot.z + start[1] * drift + (target[2] - job.spot.z) * down];
      const [f, g] = [[Math.sin(a), -Math.cos(a)], [Math.cos(p), Math.sin(p)]];
      const ahead = [f[0] * g[0], -g[1], f[1] * g[0]];
      return { eye: at.map((v, k) => v - ahead[k] * away), ahead, right: [Math.cos(a), 0, Math.sin(a)], up: [f[0] * g[1], g[0], f[1] * g[1]], away };
    };
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    /**
     * Lays a picture on the ground. Everything is measured from the point of it where the player is, which is in
     * front of the camera all the way: browsers turn a picture over when its own middle gets behind the camera.
     */
    const lay = (c, [ox, oy], size) => {
      const from = [job.spot.x - c.eye[0], y - c.eye[1], job.spot.z - c.eye[2]];
      const k = 1 / dot(from, c.ahead);
      const n = (v) => +(v * k).toPrecision(9);
      const [u, v, o] = [[size, 0, 0], [0, 0, size], from].map((a) => {
        const d = dot(a, c.ahead);
        return [n((w / 2 - ox) * d + focal * dot(a, c.right)), n((h / 2 - oy) * d - focal * dot(a, c.up)), n(d)];
      });
      return `matrix3d(${u[0]},${u[1]},0,${u[2]},${v[0]},${v[1]},0,${v[2]},0,0,1,0,${o[0]},${o[1]},0,${o[2]})`;
    };
    map.style.transformOrigin = `${px}px ${py}px`;
    const onMap = (c) => lay(c, [px, py], 1 / MAP.scale);
    const onPlan = (c) => lay(c, [PLAN.size / 2, PLAN.size / 2], PLAN.meters / PLAN.size);
    const spotIn = (c) => {
      const v = [job.spot.x - c.eye[0], y - c.eye[1], job.spot.z - c.eye[2]];
      const d = Math.max(0.1, dot(v, c.ahead));
      return `translate(${(w / 2 + (focal * dot(v, c.right)) / d).toFixed(1)}px, ${(h / 2 - (focal * dot(v, c.up)) / d).toFixed(1)}px)`;
    };
    const first = cameraAt(0);
    map.style.transform = onMap(first);
    pin.style.transform = ring.style.transform = spotIn(first);
    place = { flight, moves: [] };
    overlay.dataset.place = '';
    overlay.insertBefore(flight, overlay.querySelector('.film-shade'));
    $('film-arrived').textContent = drawn.street || 'Revere';
    if (calm) return;

    const path = [];
    for (let t = LIFT; t < LAND; t += 1 / 60) path.push([t, cameraAt((t - LIFT) / (LAND - LIFT))]);
    path.push([LAND, cameraAt(1)]);
    /** When the camera gets as close as this. */
    const when = (meters) => (path.find(([, c]) => c.away < meters) ?? path[path.length - 1])[0];
    const seen = path.filter(([, c]) => c.away < 3000);
    place.moves = [
      [map, [[0, { transform: map.style.transform, opacity: 0.28 }], [0.25, { transform: map.style.transform, opacity: 0.3 }], [1.9, { transform: map.style.transform, opacity: 1 }],
        ...path.map(([t, c]) => [t, { transform: onMap(c), opacity: 1 - smooth((t - when(1100)) / (when(420) - when(1100))) }])]],
      [plan, [[0, { transform: onPlan(seen[0][1]), opacity: 0 }],
        ...seen.map(([t, c]) => [t, { transform: onPlan(c), opacity: smooth((t - when(1700)) / (when(700) - when(1700))) * (1 - smooth((t - LAND + 0.42) / 0.4)) }])]],
      [pin, [[0, { transform: pin.style.transform, opacity: 1 }],
        ...path.map(([t, c]) => [t, { transform: spotIn(c), opacity: 1 - smooth((t - when(260)) / 0.3) }])]],
      [ring, [0, 0.4, 0.8, 1.2, 1.6, 2, 2.4, 2.8].map((t) => [t, { transform: `${ring.style.transform} scale(${(0.03 + 0.3 * t + 0.16 * t ** 3).toFixed(3)})`, opacity: t < 1.2 ? 0.9 : Math.max(0, 0.9 - (t - 1.2) * 0.6) }])],
      [line, [[0, { opacity: 0 }], [LAND - 0.5, { opacity: 0 }], [LAND - 0.2, { opacity: 0.8 }], [LAND, { opacity: 1 }]]],
    ];
  }

  /** Starts the film at the player's own place. Throws if that cannot be drawn. */
  async function startThere(job) {
    if (!window.Worker || !window.DecompressionStream) throw new Error('This browser is too old for it');
    const finer = clamp(devicePixelRatio || 1, 1, 2);
    const size = Math.min(finer, Math.sqrt((stills ? 7e5 : 16e5) / (innerWidth * innerHeight)));
    Object.assign(job, { look, plan: PLAN, width: Math.round(innerWidth * size), height: Math.round(innerHeight * size) });
    const map = new Image();
    map.src = file('city.webp');
    drawing = true;
    setTimeout(clipIn, 2500); // On a slow connection the game matters more than the film
    let photo = null;
    if (job.filmed) {
      photo = new Image();
      photo.src = file('street-tall.webp');
    }
    const seen = photo && photo.decode().then(() => photo, () => null);
    const [drawn, , last] = await Promise.all([drawPlace(job), map.decode(), seen]).finally(() => (drawing = false));
    if (closed || gone) return;
    stills = true;
    film.hidden = true;
    setPlace(job, drawn, map, last);
    begin();
    // The film has to be under way before the city keeps the page busy
    requestAnimationFrame(() => requestAnimationFrame(clipIn));
  }

  /** Starts the film on Shawmut Street. */
  function startHere() {
    if (closed || gone) return;
    base.src = file(stills ? 'map.webp' : 'start.webp');
    street.src = file('street.webp');
    if (stills) {
      film.hidden = true;
      clipIn();
      begin();
      return;
    }
    film.addEventListener('error', toStills);
    film.addEventListener(
      'playing',
      () => {
        film.classList.add('on');
        begin();
      },
      { once: true }
    );
    film.addEventListener('canplaythrough', checkClip);
    film.addEventListener('progress', checkClip);
    film.src = file('film.mp4');
    film.play().catch(toStills); // Low Power Mode on iPhone does not let clips start by themselves
    // On a slow connection the game matters more than the film
    setTimeout(clipIn, 1500);
    setTimeout(toStills, 6000);
  }

  let wasHidden = document.hidden;
  if (testing) {
    clipIn();
    return; // Automated checks measure the game, not the film
  }

  const other = elsewhere();
  if (other) startThere(other).catch(startHere);
  else startHere();
  document.addEventListener('visibilitychange', () => {
    wasHidden = wasHidden || document.hidden;
    if (!document.hidden && !closed && !stills && !heldSince && film.src && film.paused && !film.ended) film.play().catch(() => {});
  });
  overlay.addEventListener('pointerdown', skipNow);
  addEventListener('keydown', skipNow);
  raf = requestAnimationFrame(step);
})();
