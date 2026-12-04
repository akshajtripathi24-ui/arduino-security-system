// The Security System page: the hero screen, the working simulator, the screen guide, the troubleshooter and the code viewer.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };
  const led = (el, v) => { el.classList.toggle("on", v > 0); el.classList.toggle("blink", v === 2); };

  // ---------------------------------------------------------------- hero: the screen running through a normal day
  const DEMO = [
    [["Security System", "Starting..."], 0, 0], [["System Armed", "Enter Code"], 1, 0], [["Motion! 9s left", "Enter Code"], 0, 2],
    [["Motion! 7s left", "Code: 1234"], 0, 2], [["Access Granted", "System Disarmed"], 0, 0], [["System Disarmed", "Code / A=Change"], 0, 0],
  ];
  let demoI = 1;
  function demo() {
    const [l, g, r] = DEMO[demoI];
    $("hLcd0").textContent = l[0]; $("hLcd1").textContent = l[1]; led($("hG"), g); led($("hR"), r);
    demoI = (demoI + 1) % DEMO.length;
  }
  demo();
  if (!reduced) setInterval(demo, 1800);

  // ---------------------------------------------------------------- the buzzer (Web Audio, made with code)
  const Beep = {
    ctx: null, on: false, until: 0, freq: 0,
    start() {
      if (this.ctx) return;
      try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
      this.osc = this.ctx.createOscillator(); this.osc.type = "square";
      this.gain = this.ctx.createGain(); this.gain.gain.value = 0;
      this.osc.connect(this.gain); this.gain.connect(this.ctx.destination); this.osc.start();
    },
    tone(f, ms) {
      this.freq = f; this.until = ms ? performance.now() + ms : Infinity;
      if (!this.ctx || !this.on) return;
      const t = this.ctx.currentTime, gn = this.gain.gain;
      this.osc.frequency.setValueAtTime(f, t);
      gn.cancelScheduledValues(t); gn.setValueAtTime(0.04, t);
      if (ms) gn.setValueAtTime(0, t + ms / 1000);
    },
    off() { this.until = 0; if (this.ctx) { const t = this.ctx.currentTime; this.gain.gain.cancelScheduledValues(t); this.gain.gain.setValueAtTime(0, t); } },
  };
  $("snd").addEventListener("click", () => {
    Beep.on = !Beep.on;
    if (Beep.on) { Beep.start(); if (Beep.ctx) Beep.ctx.resume(); } else Beep.off();
    $("snd").textContent = Beep.on ? "🔊 Sound on" : "🔇 Sound off"; $("snd").setAttribute("aria-pressed", Beep.on);
  });

  // ---------------------------------------------------------------- the simulator's "hardware"
  let btnDown = false, dist = 150, t0 = performance.now();
  const EE = "akshajtech:security-eeprom";
  const STATE_NODE = { DISARMED: "DISARMED", ARMED: "ARMED", ENTRY: "ENTRY", ALERT: "ALERT", CONFIRM: "CONFIRM", CHANGE_OLD: "CHANGE", CHANGE_NEW: "CHANGE", CHANGE_REPEAT: "CHANGE" };
  const NICE = { BOOT: "Starting up", DISARMED: "Disarmed", ARMED: "Armed", ENTRY: "Entry countdown", ALERT: "Alarm (siren)", CONFIRM: "False alarm or real?", CHANGE_OLD: "Changing the code (old)", CHANGE_NEW: "Changing the code (new)", CHANGE_REPEAT: "Changing the code (repeat)" };
  const hw = {
    millis: () => performance.now(),
    buttonDown: () => btnDown,
    distance: () => (dist > 400 ? -1 : Math.floor(dist)),
    lcd: (l) => { $("lcd0").textContent = l[0]; $("lcd1").textContent = l[1]; },
    led: (g, r) => { $("ledG").classList.toggle("on", g); $("ledR").classList.toggle("on", r); },
    servo: (d) => { $("servoArm").style.transform = "rotate(" + (d - 90) + "deg)"; $("servoTxt").textContent = d === 0 ? "🔒 0° locked" : "🔓 90° open"; },
    tone: (f, ms) => Beep.tone(f, ms),
    noTone: () => Beep.off(),
    onState: (s) => {
      document.querySelectorAll(".sd .node").forEach((n) => n.classList.toggle("on", n.id === "sd-" + STATE_NODE[s]));
      $("stState").textContent = NICE[s] || s;
    },
    log: (t) => {
      const li = document.createElement("li"), s = document.createElement("span");
      s.textContent = ((performance.now() - t0) / 1000).toFixed(1) + " s";
      li.append(s, t); $("simLog").prepend(li);
      while ($("simLog").children.length > 40) $("simLog").lastChild.remove();
    },
    eeprom: { read: () => store.get(EE), write: (e) => { store.set(EE, e); showCode(); } },
  };
  const showCode = () => { const e = store.get(EE); $("stCode").textContent = e && e.magic === 0x42 ? e.code : "1234 (nothing saved yet)"; };
  const alarm = new SecAlarm.Alarm(hw);
  const power = (on) => {
    if (on) { t0 = performance.now(); $("simLog").innerHTML = ""; alarm.powerOn(); }
    else { alarm.powerOff(); hw.onState("OFF"); $("stState").textContent = "Off"; }
    $("power").textContent = on ? "⏻ Unplug it" : "⏻ Plug it in"; $("power").setAttribute("aria-pressed", on);
    $("device").classList.toggle("off", !on);
  };
  $("power").addEventListener("click", () => power(!alarm.powered));
  $("reset").addEventListener("click", () => {      // hold the button while plugging it in
    btnDown = true; $("bigBtn").classList.add("held");
    power(false); power(true);
    setTimeout(() => { btnDown = false; $("bigBtn").classList.remove("held"); }, 600);
  });
  showCode();
  power(true);
  setInterval(() => alarm.loop(), 10);

  // the push button
  const bb = $("bigBtn");
  const down = (e) => { btnDown = true; bb.classList.add("held"); if (e) e.preventDefault(); };
  const up = () => { btnDown = false; bb.classList.remove("held"); };
  bb.addEventListener("pointerdown", down);
  ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => bb.addEventListener(ev, up));
  bb.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); if (!btnDown) down(); } });
  bb.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") up(); });

  // the keypad
  const pressKey = (k) => {
    alarm.press(k);
    const b = document.querySelector('#keypad [data-k="' + k + '"]');
    if (b) { b.classList.add("hit"); setTimeout(() => b.classList.remove("hit"), 120); }
  };
  document.querySelectorAll("#keypad button").forEach((b) => b.addEventListener("click", () => pressKey(b.dataset.k)));
  let labSeen = false;
  if ("IntersectionObserver" in window) new IntersectionObserver((es) => es.forEach((e) => { labSeen = e.isIntersecting; })).observe($("lab"));
  window.addEventListener("keydown", (e) => {
    if (!labSeen || e.ctrlKey || e.metaKey || e.altKey || (e.target && /INPUT|SELECT|TEXTAREA|BUTTON/.test(e.target.tagName) && e.key === "Enter")) return;
    if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    let k = e.key.toUpperCase();
    if (k === "ENTER") k = "#"; if (k === "ESCAPE" || k === "BACKSPACE") k = "*";
    if (/^[0-9ABCD#*]$/.test(k)) { pressKey(k); e.preventDefault(); }
  });

  // the sensor: how far away the nearest thing is
  const setDist = (d) => {
    dist = d; $("dist").value = Math.round(d);
    $("distOut").textContent = Math.round(d) + " cm" + (d < 20 ? " · close!" : "");
    $("person").style.left = (7 + Math.min(200, d) / 200 * 86) + "%";   // the 20 cm zone ends at 15.6%
    $("track").classList.toggle("near", d < 20);
  };
  $("dist").addEventListener("input", () => { walking = null; setDist(+$("dist").value); });
  let walking = null;
  $("walk").addEventListener("click", () => {
    const from = dist, t = performance.now();
    walking = { from, t };
    const plan = [[0, from], [1400, 12], [4400, 12], [5800, 180]];
    const step = () => {
      if (!walking || walking.t !== t) return;
      const e = performance.now() - t;
      let d = plan[plan.length - 1][1];
      for (let i = 1; i < plan.length; i++) if (e < plan[i][0]) { const [a, da] = plan[i - 1], [b, db] = plan[i]; d = da + (db - da) * (e - a) / (b - a); break; }
      setDist(d);
      if (e < 5800) requestAnimationFrame(step); else walking = null;
    };
    step();
  });
  setDist(150);

  // live readouts
  setInterval(() => {
    const now = performance.now();
    const playing = Beep.until > now;
    $("buzz").textContent = playing ? "♪ " + Math.round(Beep.freq) + " Hz" : "♪ quiet";
    $("buzz").classList.toggle("on", playing);
    if (!alarm.powered) return;
    $("stTries").textContent = alarm.failedAttempts + " of 3";
    $("stLock").textContent = alarm.lockedOut ? "Locked for " + alarm.lockSecondsLeft() + " s" : "No";
    const exitLeft = alarm.state === "ARMED" ? Math.max(0, 5000 - (alarm.ms() - alarm.armedAt)) : 0;
    $("stSensor").textContent = alarm.state !== "ARMED" ? "Not watching" : exitLeft > 0 ? "Exit delay: " + Math.ceil(exitLeft / 1000) + " s" : "Watching (" + alarm.closeReadings + " of 3 close)";
  }, 50);

  // ---------------------------------------------------------------- screen guide: every screen and when it shows
  const screens = [
    { name: "Starting up", l: ["Security System", "Starting..."], g: 0, r: 0, s: "", when: "For 2 seconds after power-on." },
    { name: "Arming", l: ["System Armed", "Enter Code"], g: 1, r: 0, s: "", when: "Right after start-up or arming. The sensor ignores everything for the first 5 seconds so you can leave." },
    { name: "Typing a code", l: ["System Armed", "Code: 12"], g: 1, r: 0, s: "click", when: "As you type. Up to 8 characters. Press # to submit or * to clear." },
    { name: "Correct code", l: ["Access Granted", "System Disarmed"], g: 0, r: 0, s: "chirp", when: "After the right code + #. Shown for 1.5 seconds." },
    { name: "Disarmed", l: ["System Disarmed", "Code / A=Change"], g: 0, r: 0, s: "", when: "While disarmed. Type the code to arm, or press A to change it." },
    { name: "Wrong code", l: ["Wrong Password", "Tries: 1/3"], g: 1, r: 0, s: "buzz", when: "After a wrong code + #." },
    { name: "Lockout", l: ["Too Many Tries", "Locked 10 sec"], g: 1, r: 0, s: "buzz", when: "After the 3rd wrong code. Next time it's 30 s, then 60 s." },
    { name: "Lockout countdown", l: ["System Locked", "Wait 7 sec"], g: 1, r: 0, s: "", when: "Counts down live. Keys only make a low blip until it ends." },
    { name: "Motion seen", l: ["Motion! 8s left", "Enter Code"], g: 0, r: 2, s: "beep", when: "Something stayed closer than 20 cm for 3 readings. Type the code before it hits 0." },
    { name: "Alarm!", l: ["!! ALERT !!", "Intruder Alert!"], g: 0, r: 1, s: "siren", when: "The entry countdown ran out. The siren sweeps up and down." },
    { name: "Alarm waiting", l: ["!! ALERT !!", "Enter Alert Code"], g: 0, r: 1, s: "siren", when: "3 seconds into the alarm. Type the alert code + #." },
    { name: "Button in alarm", l: ["!! ALERT !!", "Code to Reset"], g: 0, r: 1, s: "siren", when: "The button was pressed during the alarm. Now the arm code + # resets and re-arms." },
    { name: "Real or false?", l: ["1 = False Alarm", "2 = Real Threat"], g: 0, r: 1, s: "siren", when: "After the alert code. Press 1 or 2." },
    { name: "False alarm", l: ["False Alarm", "System Disarmed"], g: 0, r: 0, s: "chirp", when: "After pressing 1." },
    { name: "Real threat", l: ["Calling 911...", ""], g: 0, r: 0, s: "", when: "After pressing 2. Followed by 'Authorities Notified', then disarmed." },
    { name: "Change code", l: ["Change: Old Code", "# = OK  * = Back"], g: 0, r: 0, s: "", when: "After pressing A while disarmed. Then 'New Code', then 'Repeat New Code'." },
    { name: "Code saved", l: ["Code Saved!", "New Code Active"], g: 0, r: 0, s: "chirp", when: "Both new codes matched. It's saved in EEPROM." },
    { name: "Button blocked", l: ["Button Locked", "Use the Code"], g: 1, r: 0, s: "blip", when: "Button pressed while armed. Disarming always needs the code." },
  ];
  const pad = (t) => (t + " ".repeat(16)).slice(0, 16);
  const list = $("simList");
  function show(i) {
    const s = screens[i];
    $("gLcd0").textContent = pad(s.l[0]); $("gLcd1").textContent = pad(s.l[1]);
    led($("gG"), s.g); led($("gR"), s.r);
    $("gSound").textContent = s.s ? "♪ " + s.s : "";
    $("simWhen").textContent = s.when;
    list.querySelectorAll("button").forEach((b, j) => b.setAttribute("aria-pressed", j === i ? "true" : "false"));
  }
  screens.forEach((s, i) => {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = s.name; b.addEventListener("click", () => show(i));
    list.appendChild(b);
  });
  show(1);

  // ---------------------------------------------------------------- troubleshooter
  const problems = [
    { g: "Screen" },
    { t: "LCD backlight is on but no text", cause: "The contrast is turned all the way down or up.",
      steps: ["Find the small blue potentiometer on the back of the I2C backpack.", "Turn it slowly with a small screwdriver while the sketch runs until text appears.", "If you only see a row of solid blocks, the LCD isn't getting data. See the next problem."] },
    { t: "LCD is blank or shows solid blocks", cause: "Wrong I2C address, or SDA/SCL wired wrong.",
      steps: ["Run the self-test and read the I2C scan in the Serial Monitor.", "If it finds <code>0x3F</code>, change <code>lcd(0x27, 16, 2)</code> to <code>lcd(0x3F, 16, 2)</code> in both sketches.", "If it finds nothing, check SDA → A4, SCL → A5, VCC → 5V, GND → GND.", "Check the backpack's jumper for the backlight is in place."] },
    { t: "Strange characters on the LCD", cause: "Loose I2C wires, or the board is browning out.",
      steps: ["Push the SDA and SCL jumpers in firmly. Short wires are better.", "If it happens when the servo moves, see \"Arduino resets when the servo moves\"."] },
    { g: "Keypad" },
    { t: "Wrong keys come out", cause: "The ribbon order is reversed or shifted.",
      steps: ["Run the self-test and press 1, 5, *, A.", "If the results look mirrored, swap the pin arrays: <code>rowPins = {6, 7, 8, 9}</code> and <code>colPins = {2, 3, 4, 5}</code>.", "If rows and columns are mixed up, the ribbon is shifted by one or more pins. Count the 8 wires again from the left."] },
    { t: "Some keys don't work", cause: "One keypad wire isn't connected.",
      steps: ["Write down which keys are dead.", "If they're all in one row (for example 4, 5, 6, B), that row's wire is loose. If they're in one column (for example 2, 5, 8, 0), it's that column's wire.", "Re-seat that jumper on both ends."] },
    { t: "Code is right but says Wrong Password", cause: "The code was changed, or extra keys were typed.",
      steps: ["Press * first to clear anything typed by accident, then type the code and #.", "If the code was changed and forgotten, hold the button while plugging the Arduino in to reset it to 1234.", "Check the keypad with the self-test. A wrong pin order can send the wrong digits."] },
    { g: "Sensor & alarm" },
    { t: "Alarm goes off by itself", cause: "The sensor sees something close, or picks up echoes.",
      steps: ["Run the self-test and watch the distance with nothing in front of it. It should be well over 20 cm.", "Aim the sensor away from walls, tables and the floor.", "Raise <code>READINGS_TO_TRIGGER</code> (for example to 5) or lower <code>TRIGGER_DISTANCE_CM</code>.", "Keep the sensor wires short and away from the servo wires."] },
    { t: "Sensor never sets it off", cause: "Wiring, power, or the exit delay.",
      steps: ["Remember the sensor is ignored for 5 seconds after arming.", "The system must show <code>System Armed</code>. It doesn't watch while disarmed.", "In the self-test, if the distance always shows <code>--</code>, Trig and Echo are swapped, or VCC isn't on 5V.", "Use a hard flat object to test. Hands work, but clothing can absorb the ping."] },
    { t: "Buzzer only makes one sound", cause: "It's an active buzzer.",
      steps: ["Active buzzers have a built-in tone, so the siren and sound effects can't change pitch.", "A passive buzzer usually has a visible green circuit board on the bottom. An active one is sealed with black resin.", "Swap it for a passive buzzer, + to D12 and − to GND."] },
    { t: "No sound at all", cause: "Wiring or polarity.",
      steps: ["Check + goes to D12 and − to GND.", "Run the self-test. It plays three tones at start-up.", "Make sure nothing else is wired to D12."] },
    { g: "Power & board" },
    { t: "Arduino resets when the servo moves", cause: "The servo pulls more current than USB can give.",
      steps: ["Put a 470–1000 µF capacitor across the servo's 5V and GND (long leg to 5V).", "Or power the servo from a separate 5V supply and connect its GND to the Uno's GND.", "Try a USB port directly on the computer, not a hub."] },
    { t: "An LED never lights", cause: "Backwards LED, or a missing resistor connection.",
      steps: ["The long leg (+) goes toward the Arduino pin, through the 220 Ω resistor.", "The short leg (−) goes to GND.", "Check green is on A0 and red on A1. The self-test lights each one."] },
    { t: "Button does nothing or acts by itself", cause: "Wired to 5V, or using the wrong legs.",
      steps: ["One side goes to A2 and the other to GND, never 5V.", "A 4-leg button has two pairs that are always joined. Use legs on opposite corners to be safe.", "The self-test prints PRESSED / released and lights the green LED while it's held."] },
    { g: "Uploading" },
    { t: "Library not found when compiling", cause: "A library isn't installed.",
      steps: ["Go to Sketch → Include Library → Manage Libraries.", "Install \"LiquidCrystal I2C\" by Frank de Brabander and \"Keypad\" by Mark Stanley.", "Restart the IDE and compile again."] },
    { t: "Upload fails (avrdude / not in sync)", cause: "Wrong board or port.",
      steps: ["Check Tools → Board is \"Arduino Uno\" and Tools → Port is the right one.", "Close any other program using the port, including another Serial Monitor.", "Unplug and plug the USB back in, then try again."] },
  ];
  const tsList = $("tsList"), tsPanel = $("tsPanel"), tsButtons = [];
  function showProblem(p, btn) {
    tsButtons.forEach((b) => { b.setAttribute("aria-pressed", b === btn ? "true" : "false"); });
    tsPanel.innerHTML = "<h3>" + p.t + "</h3><p class=\"cause\"><b>Likely cause:</b> " + p.cause + "</p><p class=\"try\">Try this</p><ol>" +
      p.steps.map((s) => "<li>" + s + "</li>").join("") + "</ol>";
  }
  let first = null;
  problems.forEach((p) => {
    if (p.g) { const h = document.createElement("p"); h.className = "grp"; h.textContent = p.g; tsList.appendChild(h); return; }
    const b = document.createElement("button");
    b.type = "button"; b.textContent = p.t;
    b.addEventListener("click", () => { showProblem(p, b); if (matchMedia("(max-width: 760px)").matches) tsPanel.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "nearest" }); });
    tsButtons.push(b); tsList.appendChild(b);
    if (!first) first = [p, b];
  });
  showProblem(first[0], first[1]);

  // ---------------------------------------------------------------- the code: loaded from the real sketch files
  if (window.Prism) document.querySelectorAll("pre.snip code").forEach((el) => Prism.highlightElement(el));
  document.querySelectorAll("code[data-src]").forEach((el) => {
    fetch(el.dataset.src, { cache: "no-cache" }).then((r) => (r.ok ? r.text() : Promise.reject(r.status))).then((t) => {
      el.textContent = t.replace(/\s+$/, "");
      const n = t.split("\n").length;
      const info = document.querySelector('[data-lines="' + el.id + '"]');
      if (info) info.textContent = n + " lines";
      if (window.Prism) Prism.highlightElement(el);
    }).catch(() => { el.textContent = "// Couldn't load the code here. It's on GitHub: " + el.dataset.src; });
  });
  document.querySelectorAll("[data-copy]").forEach((btn) => btn.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText($(btn.dataset.copy).textContent); btn.textContent = "Copied ✓"; }
    catch (e) { btn.textContent = "Select it"; }
    setTimeout(() => { btn.textContent = "Copy"; }, 1600);
  }));
})();
