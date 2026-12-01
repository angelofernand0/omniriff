import { SourceManager, initialSourceMode, type OperatingMode } from './source-manager';
import type { StateFrame, HandFrame } from './protocol/types';
import './controls.css';
import { RemoteCoach, coachConfig } from './coach/remote-coach';
import { DemoCoach } from './coach/demo-coach';
import { AutoplayShowcase } from './coach/autoplay-showcase';
import { installVoiceMic, saveVoiceMic, savedVoiceMic } from './audio/voice-mic';
import { rememberQuickStart, shouldShowQuickStart } from './onboarding';

type BrowserSource = {
  onState(cb: (frame: StateFrame) => void): void;
  onHand(cb: (frame: HandFrame) => void): void;
  sendControl(control: string, value?: number): boolean;
  isConnected(): boolean;
};
declare global { interface Window { OmniBrowserSource?: BrowserSource; OmniCoachSocket?: () => WebSocket; } }

installVoiceMic();
const manager = new SourceManager();
(window as any).OmniRiff.pedal = { connected: () => manager.pedal.isConnected };
let connected = false;
let coachLoaded = false;
let busy = false;
let startupRequest = 0;
let hasStarted = false;
const app = document.getElementById('app')!;
document.body.dataset.browser = 'true';
const params = new URLSearchParams(location.search);
const showcaseMode = params.get('showcase') === '1';
const initialMode = initialSourceMode(params);

window.OmniBrowserSource = {
  onState: cb => manager.onState(cb),
  onHand: cb => manager.onHand(cb),
  isConnected: () => connected,
  sendControl(control, value) {
    if (!connected) return false;
    if (showcaseMode) return false; // the autoplay display owns its loop and effects
    if ((control === 'filter' || control === 'reverb') && manager.activeMode === 'simulator') {
      manager.simulator.choreography.enabled = false;
      manager.simulator.controller.rearm();
    }
    return manager.sendControl(control, value);
  },
};

// Load existing classic layers in order; Python's original HTML stays untouched.
async function loadClassic(file: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL(file, location.href).href;
    script.onload = () => resolve(); script.onerror = () => reject(new Error(`Could not load ${file}`));
    document.body.append(script);
  });
}
await loadClassic('brand.js');
(window as any).OmniBrand.mount();
// @ts-expect-error This existing classic script is loaded for its side effects.
await import('../app.js');
for (const file of ['juice.js', 'riff.js', 'stage.js', 'tape.js']) await loadClassic(file);

// Riff, the real AI coach, hosted (coach/server.py). The instrument stays in this browser.
// ?coach=demo: the pitch's scripted session in the browser (coach/demo-coach.ts), no server.
// Dev demo (?coach=demo): an explicitly selected, scripted session, available without a password.
const demoCoach = !showcaseMode && params.get('coach') === 'demo' ? new DemoCoach(manager, params.get('fresh') === '1') : null;
const showcaseCoach = showcaseMode ? new AutoplayShowcase(manager) : null;
if (params.get('fresh') === '1') {   // applied once; a later reload keeps whatever the demo remembers
  const clean = new URL(location.href); clean.searchParams.delete('fresh'); history.replaceState(null, '', clean);
}
const configuredCoach = coachConfig(params);
const hosted = params.get('coach') === 'off' || demoCoach || showcaseCoach ? null : configuredCoach;
const remoteCoach = hosted ? new RemoteCoach(hosted, manager) : null;
if (demoCoach || showcaseCoach) {
  window.OmniCoachSocket = (showcaseCoach || demoCoach)!.socketFactory;
  // @ts-expect-error This existing classic script is loaded for its side effects.
  await import('../coach.js'); coachLoaded = true;
} else if (remoteCoach) {
  window.OmniCoachSocket = remoteCoach.socket;
  // @ts-expect-error This existing classic script is loaded for its side effects.
  await import('../coach.js'); coachLoaded = true;
}

const sourceButton = document.createElement('button');
sourceButton.type = 'button';
sourceButton.className = 'browser-source-button';
sourceButton.textContent = 'START SOUND';
sourceButton.setAttribute('aria-label', 'Sound and source settings');
document.getElementById('drawerBtn')!.before(sourceButton);
const helpLink = document.createElement('a');
helpLink.href = 'guide.html';
helpLink.className = 'browser-help-link';
helpLink.textContent = 'HELP';
helpLink.target = '_blank';
helpLink.rel = 'noopener';
helpLink.setAttribute('aria-label', 'Help and quick start (opens in a new tab)');
document.getElementById('drawerBtn')!.before(helpLink);

const dialog = document.createElement('dialog');
dialog.className = 'browser-settings';
dialog.setAttribute('aria-labelledby', 'browserTitle');
dialog.innerHTML = `
  <form method="dialog" class="browser-settings-heading"><h1 id="browserTitle">PLAY OMNIRIFF</h1><button aria-label="Close sound settings">×</button></form>
  <p class="browser-intro">A guitar, effects, and hand control. Right in your browser.</p>
  <section id="browserWelcome" class="browser-welcome" aria-labelledby="welcomeTitle" hidden>
    <h2 id="welcomeTitle">First time here?</h2>
    <p>Choose your input, record a phrase, and get one clear thing to practice. The quick start shows you how.</p>
    <div class="browser-actions"><a id="welcomeGuide" class="browser-guide-link" href="guide.html" target="_blank" rel="noopener">Open quick start <span class="browser-new-tab">(new tab)</span></a><button id="welcomeDismiss" type="button">Skip for now</button></div>
    <p class="browser-welcome-note">You can always reopen the guide from Help.</p>
  </section>
  <p id="browserHelpRow" class="browser-help-row"><a href="guide.html" target="_blank" rel="noopener">Help & quick start <span class="browser-new-tab">(new tab)</span></a></p>
  <label>Source<select id="browserMode"><option value="simulator">Browser simulator</option><option value="live">Live audio + camera</option></select></label>
  <p id="browserDescription"></p>
  <p id="browserStatus" role="status" aria-live="polite">Ready. Sound starts when you press Start.</p>
  <div class="browser-actions"><button type="button" id="browserStart">Start simulator</button><button type="button" id="browserMute" disabled>Mute instrument</button><button type="button" id="browserStop" disabled>Stop</button></div>
  ${showcaseMode ? '<div class="browser-actions"><button type="button" id="browserShowcase">Leave autoplay showcase</button></div><p class="browser-showcase-note">Synthetic guitar and hand, real browser loops, scripted Riff story. For watching, not live AI or a real performance.</p>' : ''}
  <fieldset id="browserLive"><legend>Live audio input & output</legend>
    <label>Audio input<select id="browserInput"><option value="">System default</option></select></label>
    <label>Input channel<select id="browserChannel"><option value="0">Channel 1 / mono</option><option value="1">Channel 2 / instrument</option></select></label>
    <label>Audio output<select id="browserOutput"><option value="">System default</option></select></label>
    <label>Camera<select id="browserCamera"><option value="">System default</option></select></label>
    <button type="button" id="browserRefresh" style="margin-top: 10px;">Refresh device list</button>
    <p>Starting requests microphone and camera access. Camera failure leaves audio and manual controls available.</p>
  </fieldset>
  <details id="browserCoach" open><summary>Riff, the AI coach <span id="coachMode"></span></summary>
    <p>${showcaseMode ? 'This is a silent, scripted visual example. The guitar and hands are simulated; coaching words and numbers are prepared, not measured from these takes. No AI server is contacted.' : 'Riff listens to each loop you record (and watches your hand if the camera is on), then picks one thing to practice. Your sound stays in this browser; finished loops go to the coach server.'}</p>
    <label hidden>Coach server<input id="coachServer" type="url" placeholder="wss://…/coach" autocomplete="off" disabled></label>
    <label hidden>Team passcode<input id="coachKey" type="password" autocomplete="off" disabled></label>
    <label>Voice mic (talking to Riff)<select id="voiceMic"><option value="">Laptop mic (automatic)</option></select></label>
    <label class="browser-check"><input id="systemVoice" type="checkbox" aria-describedby="systemVoiceHelp">System voice</label>
    <p id="systemVoiceHelp" class="browser-explainer">Read Riff’s replies aloud with a voice installed on your device. Sound and quality vary by browser and operating system. Feedback is always shown as text.</p>
    <div class="browser-actions"><button type="button" id="coachConnect" hidden>Reconnect Riff</button><button type="button" id="coachForget">Disconnect Riff</button></div>
    <p id="coachStatus" role="status" aria-live="polite"></p>
  </details>
  <details id="browserPedal"><summary>USB Pedal (Arduino footswitch) <span id="pedalMode"></span></summary>
    <p>Connect your USB Arduino footswitch (115200 baud). Tap to loop, hold to approve. <strong>Double-tap to talk to Riff</strong>: say it, then pause (or tap) to send. Riff hears the voice mic, not the guitar.</p>
    <div class="browser-actions"><button type="button" id="pedalConnect">Connect USB pedal</button></div>
    <p id="pedalStatus" role="status" aria-live="polite"></p>
  </details>
  <p class="browser-footnote">${showcaseMode ? 'The looper and effects run locally. Riff’s story here is scripted and makes no coach-server request.' : 'Filter, reverb and looping run in your browser. Riff, the coach, runs on the coach server.'}</p>`;
document.body.append(dialog);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const mode = $<HTMLSelectElement>('browserMode');
const input = $<HTMLSelectElement>('browserInput');
const output = $<HTMLSelectElement>('browserOutput');
const camera = $<HTMLSelectElement>('browserCamera');
const channel = $<HTMLSelectElement>('browserChannel');
const start = $<HTMLButtonElement>('browserStart');
const stop = $<HTMLButtonElement>('browserStop');
const mute = $<HTMLButtonElement>('browserMute');
const status = $('browserStatus');
mode.value = initialMode === 'live' ? 'live' : 'simulator';
const welcome = $('browserWelcome');
const helpRow = $('browserHelpRow');
welcome.hidden = showcaseMode || !!demoCoach || !shouldShowQuickStart();
helpRow.hidden = !welcome.hidden;
function dismissWelcome(focusInput = false) {
  rememberQuickStart(); welcome.hidden = true; helpRow.hidden = false;
  if (focusInput) mode.focus();
}
$('welcomeDismiss').addEventListener('click', () => dismissWelcome(true));
$('welcomeGuide').addEventListener('click', () => dismissWelcome());

const systemVoice = $<HTMLInputElement>('systemVoice');
const SYSTEM_VOICE_KEY = 'omniriff.systemVoiceEnabled';
type SystemVoice = { enabled(): boolean; setEnabled(enabled: boolean): void };
const voiceControl = (): SystemVoice | undefined => (window as any).OmniRiff?.systemVoice;
try { systemVoice.checked = voiceControl()?.enabled() ?? localStorage.getItem(SYSTEM_VOICE_KEY) === '1'; }
catch { systemVoice.checked = false; }
systemVoice.addEventListener('change', () => {
  const control = voiceControl();
  if (control) control.setEnabled(systemVoice.checked);
  else {
    try { localStorage.setItem(SYSTEM_VOICE_KEY, systemVoice.checked ? '1' : '0'); }
    catch { /* The current checkbox still reflects the player's choice. */ }
  }
});
window.addEventListener('omniriff:system-voice', event => {
  const enabled = (event as CustomEvent<{ enabled: boolean }>).detail?.enabled;
  if (typeof enabled === 'boolean') systemVoice.checked = enabled;
});
if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
  systemVoice.disabled = true;
  $('systemVoiceHelp').textContent = 'System voice is unavailable in this browser. Riff’s feedback is always shown as text.';
}
if (showcaseMode) systemVoice.closest('label')!.hidden = $('systemVoiceHelp').hidden = true;

function selectedMode(): OperatingMode { return mode.value as OperatingMode; }
function browserAdapter() { return manager.activeMode === 'live' ? manager.live : manager.simulator; }
function describe() {
  const selected = selectedMode();
  if (!hasStarted && !busy) status.textContent = showcaseMode ? 'Tap Start autoplay showcase to watch.'
    : selected === 'live' ? 'Tap Start live input to play.' : 'Tap Start simulator to play.';
  const liveEl = $('browserLive');
  if (liveEl) liveEl.hidden = selected !== 'live';
  $('browserDescription').textContent = {
    simulator: showcaseMode ? 'SIMULATED + SCRIPTED · An unattended visual example; no AI, camera, or pedal.' : 'SIMULATED · A generated guitar and hand run entirely in your browser.',
    live: 'Your audio input, browser effects and webcam hand tracking. Choose the instrument channel for your interface.',
    python: 'Connect to your running local engine and coach. The Python engine owns the sound; this page is its dashboard.',
  }[selected] || '';
  start.textContent = connected && manager.activeMode === selected ? 'Keep playing' : showcaseMode && selected === 'simulator' ? 'Start autoplay showcase' : { simulator: 'Start simulator', live: 'Start live input', python: 'Connect Python bridge' }[selected] || 'Start';
  start.disabled = busy;
  mode.disabled = busy; input.disabled = output.disabled = camera.disabled = channel.disabled = busy;
}
function label() {
  const active = manager.activeMode;
  if (active === 'simulator') {
    app.dataset.sim = 'browser';
    $('simChip').textContent = showcaseMode ? 'AUTOPLAY · SIMULATED & SCRIPTED' : 'BROWSER SIM · SIMULATED';
    sourceButton.textContent = showcaseMode ? 'AUTOPLAY SHOWCASE' : connected ? 'SIMULATED · SOUND' : 'SIMULATED · OFF';
  } else if (active === 'live') {
    delete app.dataset.sim;
    sourceButton.textContent = connected ? 'LIVE INPUT · SOUND' : 'LIVE INPUT · OFF';
  } else if (active === 'python') {
    if (params.get('sim')) {
      app.dataset.sim = params.get('sim')!;
      $('simChip').textContent = params.get('sim') === 'guitar' ? 'SIM GUITAR' : 'SIMULATED';
    } else delete app.dataset.sim;
    sourceButton.textContent = connected ? 'PYTHON · SOUND' : 'PYTHON · OFF';
  } else sourceButton.textContent = 'START SOUND';
  if (connected && active && active !== 'python' && browserAdapter().audio.isMuted && !showcaseMode) sourceButton.textContent = active === 'simulator' ? 'SIMULATED · MUTED' : 'LIVE INPUT · MUTED';
  $('pedalNext').hidden = active !== 'python' && !(remoteCoach || demoCoach || showcaseCoach);
  stop.disabled = !active && !busy;
  if (typeof loopControl !== 'undefined') loopControl.disabled = !connected || showcaseMode;
  stop.textContent = active === 'python' ? 'Disconnect' : 'Stop';
  mute.disabled = !active || active === 'python' || !browserAdapter().audio.isRunning;
  mute.textContent = active && active !== 'python' && browserAdapter().audio.isMuted ? 'Unmute instrument' : 'Mute instrument';
  updateSimGuitarBtn();
}
const simGuitarBtn = $('simGuitarBtn') as HTMLButtonElement | null;
function updateSimGuitarBtn() {
  if (!simGuitarBtn) return;
  const isSim = manager.activeMode === 'simulator' && connected;
  simGuitarBtn.hidden = !isSim || showcaseMode;
  if (!isSim) return;
  const playing = manager.simulator.isGuitarPlaying;
  simGuitarBtn.dataset.playing = String(playing);
  const icon = simGuitarBtn.querySelector('.sim-play-icon');
  const text = simGuitarBtn.querySelector('.sim-play-text');
  if (icon) icon.textContent = playing ? '⏸' : '▶';
  if (text) text.textContent = playing ? 'GUITAR' : 'PLAY';
  simGuitarBtn.title = playing ? 'Pause simulated guitar' : 'Play simulated guitar';
}
if (simGuitarBtn) {
  simGuitarBtn.addEventListener('click', () => {
    if (manager.activeMode === 'simulator') {
      manager.simulator.toggleGuitar();
      updateSimGuitarBtn();
    }
  });
}
manager.simulator.onGuitarState(() => updateSimGuitarBtn());
let loopControl: HTMLButtonElement | undefined;
manager.onConnection(info => {
  connected = info.status === 'connected';
  status.dataset.kind = info.status;
  status.textContent = info.message || ({ starting: 'Starting…', connected: 'Connected.', disconnected: 'Disconnected. Waiting for the source.', stopped: 'Stopped. Microphone, camera and browser audio are released.', error: 'Could not start the source.' })[info.status];
  describe(); label();
});
manager.onModeChange(() => label());
loopControl = document.createElement('button');
loopControl.type = 'button'; loopControl.className = 'browser-loop-control'; loopControl.textContent = 'Record loop'; loopControl.disabled = true;
loopControl.addEventListener('click', () => window.OmniBrowserSource!.sendControl('loop'));
document.querySelector('.loop-state')!.append(loopControl);
manager.onState(frame => {
  loopControl!.disabled = !connected || showcaseMode;
  loopControl!.textContent = { idle: 'Record loop', recording: 'Finish recording', playing: 'Clear loop' }[frame.loop.state];
  if (manager.activeMode !== 'python') {
    $('loopHint').textContent = { idle: 'Tap Record loop to begin', recording: 'Tap Finish to hear your loop', playing: 'Your loop is playing' }[frame.loop.state];
    const emptyHint = document.querySelector('#waveEmpty > span');
    if (emptyHint) emptyHint.textContent = 'Tap Record loop. Play. Tap Finish.';
  }
  updateSimGuitarBtn();
});

const voiceMic = $<HTMLSelectElement>('voiceMic');
voiceMic.addEventListener('change', () => saveVoiceMic(voiceMic.value));
async function refreshDevices() {
  await manager.live.devices.enumerate();
  for (const [select, devices] of [
    [input, manager.live.devices.audioInputs],
    [output, manager.live.devices.audioOutputs],
    [camera, manager.live.devices.videoInputs],
    [voiceMic, manager.live.devices.audioInputs],
  ] as const) {
    const previous = select === voiceMic ? savedVoiceMic() : select.value;
    select.replaceChildren(new Option(select === voiceMic ? 'Laptop mic (automatic)' : 'System default', ''));
    for (const device of devices) select.add(new Option(device.label, device.deviceId));
    if (Array.from(select.options).some(option => option.value === previous)) select.value = previous;
  }
}
$('browserRefresh').addEventListener('click', () => { void refreshDevices().catch(error => { status.textContent = String(error); }); });
output.addEventListener('change', async () => {
  const deviceId = output.value;
  manager.live.devices.selectedAudioOutputId = deviceId || null;
  await manager.live.audio.setAudioOutput(deviceId);
  await manager.simulator.audio.setAudioOutput(deviceId);
});
mode.addEventListener('change', () => { describe(); });
function openSettings() {
  if (!document.getElementById('drawer')!.hidden) document.getElementById('drawerClose')!.click();
  describe(); dialog.showModal();
  if (!showcaseMode) void refreshDevices().catch(() => { /* no media devices */ });
}
sourceButton.addEventListener('click', openSettings);
const rigSettings = document.createElement('button');
rigSettings.type = 'button'; rigSettings.className = 'browser-source-button'; rigSettings.textContent = 'SOUND & SOURCE';
rigSettings.setAttribute('aria-label', 'Sound and source settings in rig');
rigSettings.addEventListener('click', openSettings);
document.querySelector('#drawer h2')!.after(rigSettings);
start.addEventListener('click', async () => {
  if (busy) return;
  const request = ++startupRequest;
  hasStarted = true;
  busy = true; describe(); label();
  const requested = selectedMode();
  try {
    if (showcaseCoach && requested !== 'simulator') {
      await manager.stop();
      const url = new URL(location.href); url.searchParams.delete('showcase'); url.searchParams.set('source', requested);
      location.assign(url); return;
    }
    if (coachLoaded && !(remoteCoach || demoCoach || showcaseCoach) && requested !== 'python') {
      await manager.stop();
      if (request !== startupRequest) return;
      const url = new URL(location.href); url.searchParams.set('source', requested);
      url.searchParams.delete('sim');
      location.assign(url);
      return;
    }
    manager.live.devices.selectedAudioInputId = input.value || null;
    manager.live.devices.selectedAudioOutputId = output.value || null;
    manager.live.devices.selectedVideoInputId = camera.value || null;
    manager.live.devices.selectedChannel = Number(channel.value);
    await manager.live.audio.setAudioOutput(output.value);
    await manager.simulator.audio.setAudioOutput(output.value);
    manager.simulator.gestureTarget = manager.live.gestureTarget = 'filter';
    if (requested === 'python' && remoteCoach) throw new Error('Disconnect Riff (the hosted coach) before using the Python bridge.');
    if (requested === 'python' && !coachLoaded) {
      // @ts-expect-error This existing classic script is loaded for its side effects.
      await import('../coach.js'); coachLoaded = true;
      if (request !== startupRequest) return;
    }
    if (requested === 'live' && manager.activeMode === 'live') await manager.stop();
    if (request !== startupRequest) return;
    await manager.setMode(requested);
    if (request !== startupRequest) return;
    const address = new URL(location.href); address.searchParams.set('source', requested); history.replaceState(null, '', address);
    if (requested !== 'python') {
      const adapter = browserAdapter();
      adapter.controller.rearm();
      adapter.audio.setInputChannel(Number(channel.value));
      if (requested === 'simulator') {
        manager.simulator.choreography.enabled = !demoCoach;   // dev demo: no automatic hand, you drive it
        if (demoCoach) manager.simulator.hand.present = false;
        adapter.audio.setSynthAuto(true);
        adapter.audio.setSynthBpm(92);
      }
      if (showcaseCoach && requested === 'simulator') {
        if (!adapter.audio.isMuted) adapter.audio.toggleMute(); // display-only by default
        showcaseCoach.start();
      }
      if (!remoteCoach && !demoCoach && !showcaseCoach) $('coachLine').textContent = 'Play freely. Open settings to connect Riff, the coach.';
    }
    dialog.close();
    if (!showcaseMode) void refreshDevices().catch(() => { /* labels stay generic */ });
  } catch (error) {
    if (request !== startupRequest) return;
    status.dataset.kind = 'error';
    status.textContent = error instanceof Error ? error.message : String(error);
  } finally { if (request === startupRequest) { busy = false; describe(); label(); } }
});
stop.addEventListener('click', async () => {
  const python = manager.activeMode === 'python' || (coachLoaded && !(remoteCoach || demoCoach || showcaseCoach)) || (busy && selectedMode() === 'python');
  showcaseCoach?.stop();
  ++startupRequest; busy = false; describe();
  await manager.stop(); connected = false; label();
  if (python) location.reload(); // unload the coach socket too; the Python instrument keeps playing
});
mute.addEventListener('click', () => { if (manager.activeMode !== 'python') browserAdapter().audio.toggleMute(); label(); });
const pendingControls = setInterval(() => { if (busy) label(); }, 200);
window.addEventListener('pagehide', () => { clearInterval(pendingControls); showcaseCoach?.stop(); ++startupRequest; busy = false; void manager.stop(); });
$('browserShowcase')?.addEventListener('click', () => {
  const next = new URL(location.href);
  next.searchParams.delete('showcase');
  next.searchParams.delete('coach');
  location.assign(next);
});
const coachServer = $<HTMLInputElement>('coachServer');
coachServer.value = configuredCoach?.url ?? '';
const coachStatus = $('coachStatus');
coachStatus.textContent = showcaseCoach ? 'Autoplay showcase: scripted, visual-only, no AI server.' : demoCoach ? 'Dev demo: the pitch session, scripted in this browser.' : remoteCoach ? 'Connecting to Riff…' : configuredCoach ? 'Riff is disconnected.' : 'Riff is unavailable. Please try again later.';
$('coachConnect').hidden = !!remoteCoach || !configuredCoach;
$('coachForget').hidden = !remoteCoach;
if (remoteCoach) remoteCoach.status = text => { coachStatus.textContent = text; };
function reloadWithCoach(enabled: boolean) {
  const next = new URL(location.href);
  next.searchParams.delete('coachserver'); next.searchParams.delete('coachkey'); next.searchParams.delete('coach');
  if (!enabled) next.searchParams.set('coach', 'off');
  if (manager.activeMode && manager.activeMode !== 'python') next.searchParams.set('source', manager.activeMode);
  location.assign(next);
}
$('coachConnect').addEventListener('click', () => reloadWithCoach(true));
$('coachForget').addEventListener('click', () => reloadWithCoach(false));

$('coachMode').textContent = showcaseCoach ? '· SCRIPTED SHOWCASE' : demoCoach ? '· DEV DEMO' : remoteCoach ? '· LIVE' : '';
for (const id of ['coachServer', 'coachKey', 'coachConnect', 'coachForget']) {
  const el = document.getElementById(id);
  const row = el?.closest('label') ?? el;
  if (row && (demoCoach || showcaseCoach)) (row as HTMLElement).hidden = true;   // scripted modes need no server
}

const pedalConnect = $<HTMLButtonElement>('pedalConnect');
const pedalStatus = $('pedalStatus');
const pedalMode = $('pedalMode');

function updatePedalUi() {
  const isConn = manager.pedal.isConnected;
  pedalConnect.textContent = isConn ? 'Disconnect pedal' : 'Connect USB pedal';
  pedalMode.textContent = isConn ? '· ON' : manager.pedal.status === 'error' ? '· ERROR' : '';
  if (!manager.pedal.isSupported()) {
    pedalConnect.disabled = true;
    pedalStatus.textContent = 'Web Serial is not supported in this browser (available in Chrome/Edge).';
  } else if (isConn) {
    pedalStatus.textContent = `Connected at 115200 baud. Events: ${manager.pedal.accepted} ok, ${manager.pedal.dropped} dropped.`;
  } else if (manager.pedal.lastError) {
    pedalStatus.textContent = manager.pedal.lastError;
  } else {
    pedalStatus.textContent = 'Not connected. Connect your Arduino footswitch via USB.';
  }
}

manager.pedal.onStatus(() => updatePedalUi());
manager.pedal.onAction(() => updatePedalUi());

pedalConnect.addEventListener('click', async () => {
  if (manager.pedal.isConnected) {
    await manager.pedal.disconnect();
    updatePedalUi();
  } else {
    try {
      await manager.pedal.requestAndConnect();
      updatePedalUi();
    } catch {
      updatePedalUi();
    }
  }
});
updatePedalUi();
if (showcaseMode) $('browserPedal').hidden = true;
if (showcaseMode) voiceMic.closest('label')!.hidden = true;

const pedalLed = document.getElementById('st-arduino');
if (pedalLed) {
  pedalLed.style.cursor = 'pointer';
  pedalLed.setAttribute('title', 'Click to connect USB Arduino pedal');
  pedalLed.addEventListener('click', () => {
    dialog.showModal();
    const pedalDetails = $('browserPedal') as HTMLDetailsElement | null;
    if (pedalDetails) pedalDetails.open = true;
  });
}
describe();
if (!showcaseMode) void refreshDevices().catch(() => { /* no media devices */ });
dialog.showModal();
if (!welcome.hidden) rememberQuickStart();
