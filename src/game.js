// Game: ties sim, mission runner, renderer, input, HUD and screens together and owns the run state.
import { createSim, step, setTimerMode, setReduceMotion, flushCitizenEvents } from './sim.js';
import { menuFor, act, command, nearestCitizen, setTalk, COMMANDS } from './citizens.js';
import { createCitizenUi } from './citizen-ui.js';
import { createRunner } from './mission.js';
import { makeFrame } from './renderer.js';
import { createLoop } from './loop.js';
import { createMinimap } from './minimap.js';
import { loadProgress, saveProgress, recordCompletion } from './progress.js';
import { bestWeapon } from './abilities.js';
import { currentStage } from './objectives.js';
import { RANKS } from './style.js';
import { createOrbit, updateOrbit, relativeMove, FORWARD_UP, TPCAM } from './camera.js';

const hashSeed = (id) => [...String(id)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`;
const FAIL_TEXT = { wrecked: 'Your chariot is wrecked.', defeated: 'You are overcome. Next time: roll clear, block as the blow lands, and strike in the opening after it.', time: 'Time ran out.', seen: 'You were seen.' };
// Events the HUD already captions itself (hud.handleEvents). Every other audible event gets its caption line from audio.captionFor, so no sound is caption-less.
const HUD_CAPTIONED = new Set(['vault', 'pickup', 'hit-enemy', 'enemy-down', 'enemy-fell', 'shove-hit', 'stagger', 'dodge', 'tired', 'climb', 'blocked', 'parry', 'guard-break', 'tap', 'whiff', 'shot', 'drawn', 'no-arrows', 'target-hit', 'weapon', 'refused', 'seen', 'hurt', 'ability']);
const CAPTION_GAP = { swing: 1, shove: 1, windup: 0.4, 'enemy-swing': 99, 'enemy-arrow': 0.6, 'arrow-hit': 0.6 }; // seconds between captions of one kind (99 = never: the wind-up caption already said it)
const CHATTER = new Set(['win', 'fail', 'cliffhanger', 'rank-s']); // lines shown on the end screens, not as live captions
const SHAKE = { hurt: 0.6, finisher: 0.5, phase: 0.8, parry: 0.3, 'shield-break': 0.3, 'captain-down': 0.8 }; // screenshake per event; none at all under reduced motion

// Short sound-style captions for the citizen and band events (shown with hud.cue, the polite caption line). Dialogue itself is a caption with the speaker's name.
const LEAVE = { hurt: 'too hurt to go on', dharma: 'cannot follow a dim lamp', trust: 'lost trust', sent: 'sent home' };
const CIT_CUE = {
  'ally-join': (e) => `[${e.name} joins you]`, 'ally-leave': (e) => `[${e.name} leaves: ${LEAVE[e.reason] || 'goes home'}]`, 'ally-down': (e) => (e.crew ? '[A companion is knocked down]' : '[A bystander is knocked down]'),
  'ally-fetch': (e) => `[Companion fetches ${e.kind}]`, 'ally-drop': (e) => `[Companion sets down ${e.kind}]`, 'ally-distract': () => '[Companion draws the guard\'s gaze]', 'ally-spotted': () => '[Spotted! The helper runs]',
  'crew-command': (e) => `[Band: ${e.verb}]`, 'crew-idle': () => '[Band: nothing to do]', 'crew-clear': () => '[Band: target down]', 'citizen-refuse': () => '[Turns away]', 'citizen-greet': () => '[Namaste]',
  'citizen-take': (e) => (e.theft ? '[Taken without leave]' : '[Given freely]'), 'citizen-trade': (e) => `[Bought ${e.item}]`, 'citizen-help': () => '[A need is met]', 'ally-windup': () => '[Companion readies a blow]', 'ally-hit': () => '[Companion strikes]',
};
const CIT_GAP = { 'ally-windup': 1.2, 'ally-hit': 1.2, 'citizen-greet': 0.8, 'ally-down': 0.6 };

export function createGame({ mission, world, renderer: initialRenderer, input, hud, screens, audio, settings, onSettings, dev = false, npcs = null }) {
  let renderer = initialRenderer;
  let sim = null;
  let runner = null;
  let paused = true;
  let effects = { shake: 0, flash: 0 };
  let hintClock = 0;
  let lastSay = {};
  let attempt = 0;
  let progress = loadProgress();
  let lastKit = '';
  let lastVitals = '';
  let lastObj = '';
  let lastStage = '';
  const orbit = createOrbit();
  const usesOrbit = () => !!(renderer && renderer.orbit && world.mode === 'foot'); // third-person only with the 3D renderer on foot
  const camera = () => (usesOrbit() ? { yaw: orbit.yaw, pitch: orbit.pitch } : { yaw: FORWARD_UP, pitch: orbit.pitch });
  function syncCamera() {
    input.state.cameraLook = usesOrbit();
    const g = typeof document !== 'undefined' ? document.getElementById('game') : null;
    if (g) g.dataset.cam = usesOrbit() ? 'orbit' : 'map';
  }

  const minimap = createMinimap(typeof document !== 'undefined' ? document.getElementById('minimap') : null, world);
  const loop = createLoop({ update, render });
  if (dev && typeof globalThis !== 'undefined') globalThis.__dharmastra = { get sim() { return sim; } }; // ?dev=1 only: lets tools/cdp.mjs read and move the sim during a real-browser playtest

  function newRun() {
    attempt += 1;
    progress = loadProgress();
    const kit = dev ? ['crouch', 'vault', 'staff'] : progress.abilities; // ?dev=1 lends every ability for testing
    const lent = Array.isArray(mission.lends) ? mission.lends : [];
    const abilities = [...kit, ...lent];
    const weapon = abilities.includes(progress.weapon) ? progress.weapon : bestWeapon(abilities); // the weapon you last held, else the best you own
    sim = createSim(world, { timerMode: settings.timer, abilities, weapon, seed: hashSeed(mission.id) + attempt, reduceMotion: settings.reduceMotion, npcs });
    closeSheet(false);
    lastKit = ''; lastObj = ''; lastVitals = ''; lastStage = '';
    hud.setStyle?.(null); hud.setBoss?.(null);
    { const g = typeof document !== 'undefined' ? document.getElementById('game') : null; if (g?.dataset) g.dataset.fight = world.flow ? '1' : '0'; }
    effects = { shake: 0, flash: 0 };
    lastSay = {};
    hud.clearCaption();
    runner = createRunner(mission, {
      onObjective: (o) => { if (o && !world.flow) { hud.setObjective(o.text); hud.announce(`Objective: ${o.text}`); } },
      onSay: (line) => { lastSay[line.trigger] = line; if (!CHATTER.has(line.trigger)) hud.showCaption(line); },
    });
    orbit.yaw = sim.chariot.angle ?? FORWARD_UP; orbit.pitch = createOrbit().pitch; orbit.swing = null; orbit.fwdT = 0;
    syncCamera();
    runner.start();
    refreshHud();
    input.reset();
    input.state.enabled = true;
    paused = false;
    screens.hide();
    hud.setHint(1, 0, '');
    document.getElementById('pause-btn').focus();
    hud.chapter?.(mission.era, mission.title);
    setTimeout(() => { if (!paused) { hud.tip?.('move'); if (usesOrbit()) hud.tip?.('look'); } }, 3400); // first-run tips, after the title card
    loop.start();
  }

  function refreshHud() {
    hud.setHealth(sim.health, sim.t.maxHealth);
    hud.setCheckpoints(sim.checkpoint, world.checkpoints.length);
    hud.setTimer(sim.timeLeft);
    syncRules();
  }

  // Objective list and kit are redrawn only when they change, so the page is not rebuilt every frame.
  function syncRules() {
    if (!sim?.rules2 || !sim.objectives) return;
    // Checkpoint objectives are already shown as the current objective and the pips, so the list holds the extra ones (collect, evade).
    const list = sim.objectives.items.filter((o) => o.type !== 'reach' && (o.unlock || 0) <= sim.checkpoint).map((o) => ({ id: o.id, text: o.text, state: o.state, optional: o.optional, progress: ['collect', 'do', 'defeat', 'waves'].includes(o.type) ? { n: o.progress, total: o.goal } : null }));
    const okey = JSON.stringify(list);
    if (okey !== lastObj) { lastObj = okey; hud.setObjectives(list); }
    if (world.flow) { // a fight-driven level: the one-line objective is the stage you are in (fight, run, fight, run, boss, run), with wave n/total beside it
      const st = currentStage(sim.objectives, world.flow); const sk = JSON.stringify(st);
      if (sk !== lastStage) { const was = lastStage ? JSON.parse(lastStage)?.id : null; lastStage = sk; if (st) { hud.setObjective(st.text, st.text, st.progress); if (st.id !== was) hud.announce(`Objective: ${st.text}`); } }
    }
    if (world.rank && sim.style) { const S = sim.style; hud.setStyle?.({ rank: RANKS[S.rank], index: S.rank, meter: S.meter / 100, combo: S.combo, peak: S.peak }); }
    { const cap = sim.enemies.find((e) => e.kind === 'captain' && e.state !== 'down' && e.wave); const bo = sim.objectives.items.find((o) => o.boss && o.state === 'active');
      hud.setBoss?.(cap && bo ? { name: bo.boss, hp: cap.hp / cap.maxHp, phase: cap.phaseNo, phases: 3 } : null); }
    const key = `${sim.abilities.join()}|${sim.player.weapon}|${sim.player.crouching}`;
    if (key !== lastKit) { lastKit = key; hud.setAbilities({ abilities: sim.abilities, weapon: sim.player.weapon, crouch: sim.player.crouching }); }
    const P = sim.player; const drawing = P.state === 'aim';
    const vk = `${Math.round(P.stamina / 5)}|${P.arrows}|${drawing ? Math.round(P.draw * 10) : -1}`; // redrawn only when the rounded numbers change
    if (vk !== lastVitals) { lastVitals = vk; hud.setVitals({ stamina: P.stamina / 100, arrows: P.arrows, draw: P.draw / 0.9, drawing }); }
  }

  function update(dt) {
    if (paused || sim.status !== 'playing' || cui.isOpen) return; // the talk sheet pauses the world and the clock (WCAG 2.2.1)
    const inp = input.read();
    let controls = inp;
    if (sim.foot) {
      if (usesOrbit()) { updateOrbit(orbit, dt, inp.look, inp, settings.reduceMotion, TPCAM, { facing: sim.chariot.angle, autoCentre: settings.autoCentre !== false }); if (inp.look.reset) hud.announce('Camera behind you.'); }
      const m = relativeMove(inp.mx, inp.my, camera().yaw); // the stick is relative to the camera, like a GTA-style game
      controls = { ...inp, mx: m.mx, my: m.my };
    }
    const events = step(sim, dt, controls);
    effects.shake = Math.max(0, effects.shake - dt * 3);
    effects.flash = Math.max(0, effects.flash - dt * 2.5);
    for (const e of events) onEvent(e);
    if (sim.rules2) hud.handleEvents(events);
    if (events.length) refreshHud();
    syncRules();
    hintClock -= dt;
    if (hintClock <= 0) { hintClock = 0.25; updateHint(); hud.setTimer(sim.timeLeft); }
  }

  function updateHint() {
    const next = world.checkpoints[sim.checkpoint];
    hud.tipFor?.(sim);
    const foe = world.flow ? sim.enemies.filter((e) => e.state !== 'down').sort((a, b) => Math.hypot(a.x - sim.chariot.x, a.y - sim.chariot.y) - Math.hypot(b.x - sim.chariot.x, b.y - sim.chariot.y))[0] : null;
    if (foe) { hud.setHint(foe.x - sim.chariot.x, foe.y - sim.chariot.y, 'Enemy', usesOrbit() ? orbit.yaw : undefined); return; } // in a fight the arrow points at the nearest enemy // a one-icon tip the first time a vault, duck or dodge is needed
    if (next) hud.setHint(next.x - sim.chariot.x, next.y - sim.chariot.y, `Checkpoint ${sim.checkpoint + 1}`, usesOrbit() ? orbit.yaw : undefined);
  }

  const capAt = {}; const sayAt = {};
  function citizenEvent(e) {
    if (e.type === 'citizen-say') { if (!cui.isOpen) hud.showCaption({ speaker: e.speaker, text: e.text }); return; } // in the sheet the line is already on screen and read out
    if (e.type === 'dharma') { hud.cue?.(`[Lamp: ${e.tier}]`); hud.announce(`Lamp of Dharma ${e.delta > 0 ? 'brighter' : 'dimmer'}: ${e.tier}.`); return; }
    const f = CIT_CUE[e.type]; if (!f) return; const gap = CIT_GAP[e.type] ?? 0;
    if (gap && capAt[e.type] != null && sim.elapsed - capAt[e.type] < gap) return; capAt[e.type] = sim.elapsed;
    const text = f(e); hud.cue?.(text); if (!/^\[(Companion (readies|strikes))/.test(text)) hud.announce(text.replace(/[\[\]]/g, ''));
  }

  // ---- the talk and orders sheet (src/citizen-ui.js): opening it pauses the world; every choice is answered by src/citizens.js
  function talkModel(id, page = 'root', line = '') {
    const m = menuFor(sim, id, page); if (!m) return null;
    return { kind: 'citizen', id, page, title: m.name, sub: `${m.role} \u00b7 ${cui.moodWord(m.mood)} \u00b7 Trust ${m.trust} \u00b7 ${m.coins} coins`, line: line || m.line || m.said || '', choices: m.choices };
  }
  function ordersModel(line = '') {
    const ui = sim.npcData.ui; const names = sim.crew.order.map((i) => sim.citizens.find((c) => c.id === i)?.name).filter(Boolean).join(', ');
    return { kind: 'orders', title: ui.orders, sub: `${sim.crew.order.length} of ${sim.crew.max}: ${names}`, line: line || ui[`cmd_${sim.crew.command}`] || '',
      choices: [...COMMANDS, 'release'].map((v) => ({ verb: 'cmd', arg: v, label: ui[v], pressed: v === 'release' ? null : v === sim.crew.command, aria: `${ui[v]}: whole band` })) };
  }
  function lockWorld() { input.state.enabled = false; input.reset(); }
  function openTalk() {
    if (!sim?.citizens?.length || paused || sim.status !== 'playing' || cui.isOpen) return;
    const c = nearestCitizen(sim); if (!c) { hud.announce('No one is close enough to talk to.'); return; }
    setTalk(sim, c.id); lockWorld(); cui.show(talkModel(c.id));
  }
  function openOrders() {
    if (!sim?.citizens?.length || paused || sim.status !== 'playing' || cui.isOpen) return;
    if (!sim.crew.order.length) { hud.announce('No companions yet. Ask someone to join you.'); return; }
    lockWorld(); cui.show(ordersModel());
  }
  function closeSheet(refocus = true) {
    if (sim?.citizens) setTalk(sim, null);
    if (cui.isOpen) cui.hide(refocus ? 'pause-btn' : null);
    if (sim && sim.status === 'playing' && !paused && refocus) { input.state.enabled = true; input.reset(); }
  }
  function chooseSheet(c, model) {
    if (model.kind === 'orders') {
      const r = command(sim, c.arg); for (const e of flushCitizenEvents(sim)) onEvent(e);
      if (r.ok) { closeSheet(); hud.announce(r.line); } else cui.update(ordersModel(r.line));
      return;
    }
    const r = act(sim, model.id, c.verb, c.arg);
    for (const e of flushCitizenEvents(sim)) onEvent(e);
    cui.update(talkModel(model.id, r.page || 'root', r.line));
  }
  const cui = createCitizenUi(typeof document !== 'undefined' ? document : { getElementById: () => null, defaultView: null }, { onTalk: openTalk, onOrders: openOrders, onChoose: chooseSheet, onClose: () => closeSheet() });

  function onEvent(e) {
    if (sim.citizens?.length) citizenEvent(e);
    runner.handle(e, sim.elapsed);
    if (!settings.reduceMotion && SHAKE[e.type]) { effects.shake = Math.max(effects.shake, SHAKE[e.type]); if (e.type === 'hurt') { effects.flash = 1; hud.hitFlash?.(); } }
    audio.playEvent(e);
    if (sim.rules2) {
      const c = audio.captionFor?.(e); const gap = CAPTION_GAP[e.type] ?? 0.5;
      if (c && !HUD_CAPTIONED.has(e.type) && (capAt[e.type] == null || sim.elapsed - capAt[e.type] >= gap)) { capAt[e.type] = sim.elapsed; hud.cue?.(c); }
      const line = audio.announceFor?.(e);
      if (line && e.type !== 'hurt' && (sayAt[e.type] == null || sim.elapsed - sayAt[e.type] >= 0.8)) { sayAt[e.type] = sim.elapsed; hud.announce(line); } // 'hurt' is already announced by the HUD, with its damage
    }
    if (e.type === 'wall') hud.announce('You bump a wall. No harm done.');
    else if (e.type === 'checkpoint') hud.announce(`Checkpoint ${e.n} of ${world.checkpoints.length} reached.`);
    else if (e.type === 'win') endRun(true);
    else if (e.type === 'fail') endRun(false, e.reason);
  }

  function endRun(won, reason) {
    closeSheet(false);
    input.state.enabled = false;
    input.reset();
    hud.clearCaption();
    if (won) {
      const grants = mission.rewards?.grants || [];
      if (!dev) { progress = recordCompletion(loadProgress(), mission.id, sim.elapsed, grants, bestWeapon(grants)); saveProgress(progress); }
      for (const a of grants) hud.announce(`New ability learned: ${a}.`);
      audio.play('win');
      const result = world.rank ? sim.result : null; const cliff = runner.lines('cliffhanger');
      if (result) hud.announce(`Rank ${result.rank}. Best combo ${result.maxCombo}. Blows taken ${result.hurts}.`);
      for (const l of cliff) hud.announce(`${l.speaker}: ${l.text}`);
      screens.showWin({ time: fmt(sim.elapsed), health: sim.health }, mission.events, lastSay['rank-s'] || lastSay.win, { result, cliff });
    } else {
      audio.play('fail');
      screens.showFail(FAIL_TEXT[reason] || 'The mission failed.', lastSay.fail);
    }
  }

  function render() {
    if (!sim) return;
    const frame = makeFrame(sim, effects, settings.reduceMotion, camera(), { blood: settings.blood !== false });
    renderer.render(frame);
    minimap.draw(frame);
    hud.setProps?.(frame);
    if (frame.citizens.length) { const h = frame.hud; cui.setPrompt(h.citizenPrompt ? { id: h.citizenId, text: h.citizenPrompt } : null); cui.setCrew(h.crew, h.crewMax); cui.setDharma({ value: h.dharmaValue, tier: h.dharmaTier }); }
  }

  function pause() {
    if (!sim || sim.status !== 'playing') return;
    if (cui.isOpen) closeSheet(false);
    if (paused) { if (screens.current === 'screen-pause') resume(); return; }
    paused = true; input.state.enabled = false; input.reset();
    screens.show('screen-pause');
  }

  function resume() {
    paused = false; input.state.enabled = true;
    screens.hide();
    document.getElementById('pause-btn').focus();
  }

  return {
    pause, resume, restart: newRun, start: newRun,
    applySettings() {
      input.state.autoDrive = settings.autoDrive;
      if (sim && sim.timerMode !== settings.timer) { setTimerMode(sim, settings.timer); refreshHud(); }
      if (sim) setReduceMotion(sim, settings.reduceMotion); // hit-stop and slow motion stop at once under reduced motion
      onSettings?.();
    },
    menu() {
      paused = true; input.state.enabled = false; sim = null; loop.stop();
      screens.show('screen-start');
    },
    showFrame() { render(); },
    setRenderer(r) { renderer = r; syncCamera(); render(); },
    get status() { return sim?.status; },
  };
}
