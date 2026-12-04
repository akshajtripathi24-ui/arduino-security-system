// The security system's brain, copied line by line from security_system.ino so the page simulator behaves exactly like the Arduino.
// No web page code in here: the page plugs in the "hardware" (screen, LEDs, buzzer, servo, sensor, button) through `hw`.
(function (root) {
  "use strict";
  const S = {
    TRIGGER_DISTANCE_CM: 20, READINGS_TO_TRIGGER: 3, SENSOR_INTERVAL: 100, EXIT_DELAY: 5000, ENTRY_DELAY: 10000, ENTRY_TIMEOUT: 8000,
    MAX_ATTEMPTS: 3, LOCKOUT_TIMES: [10000, 30000, 60000], MIN_CODE_LEN: 4, MAX_CODE_LEN: 8, HIDE_CODE: false,
    DEFAULT_ARM_PASSWORD: "1234", ALERT_PASSWORD: "2468",
  };
  // sounds: lists of [frequency in Hz, length in ms]
  const N = { CLICK: [[2000, 30]], GOOD: [[1500, 80], [2000, 80], [2600, 120]], BAD: [[400, 200], [250, 400]], DENY: [[200, 80]], WARN: [[1000, 100]] };
  const CHANGE = ["CHANGE_OLD", "CHANGE_NEW", "CHANGE_REPEAT"];

  function Alarm(hw) { this.hw = hw; this.powered = false; this.keys = []; }
  const A = Alarm.prototype;

  A.ms = function () { return this.hw.millis() - this.t0; };   // millis() since power-on

  // ---------- setup() ----------
  A.powerOn = function () {
    const h = this.hw;
    Object.assign(this, {
      t0: h.millis(), powered: true, keys: [], armPassword: S.DEFAULT_ARM_PASSWORD, entered: "", newCode: "", state: "BOOT",
      resetRequested: false, failedAttempts: 0, lockoutLevel: 0, lockedOut: false, lockoutStart: 0, lockoutDuration: 0, lastKeyTime: 0,
      armedAt: 0, entryStart: 0, alertStart: 0, lastSensorTime: 0, closeReadings: 0, messageStart: 0, messageDuration: 0, notifiedPending: false,
      lastButtonState: true, lastChange: 0, lastRedraw: 0, melody: null, melodyIndex: 0, noteStart: 0, sirenOn: false, lastSirenUpdate: 0, lastWarnBeep: 0,
    });
    h.servo(0); h.led(false, false);
    // hold the button while powering on to reset a forgotten code
    if (h.buttonDown()) {
      this.armPassword = S.DEFAULT_ARM_PASSWORD; this.saveCode();
      this.printLine(0, "Code Reset To"); this.printLine(1, "Default: " + S.DEFAULT_ARM_PASSWORD);
      h.log("Button held at power-on: code reset to " + S.DEFAULT_ARM_PASSWORD);
      this.boot = 1; this.bootUntil = 2000;
    } else {
      this.loadCode(); this.starting();
    }
  };
  A.starting = function () { this.printLine(0, "Security System"); this.printLine(1, "Starting..."); this.boot = 2; this.bootUntil = this.ms() + 2000; };
  A.powerOff = function () { this.powered = false; this.hw.noTone(); this.hw.led(false, false); this.hw.lcd(["", ""]); this.lines = ["", ""]; };
  A.press = function (k) { if (this.powered) this.keys.push(k); };

  // ---------- loop() ----------
  A.loop = function () {
    if (!this.powered) return;
    if (this.boot) {                       // the blocking delay(2000)s in setup(): keys pressed now are missed
      this.keys = [];
      if (this.ms() < this.bootUntil) return;
      if (this.boot === 1) { this.starting(); return; }
      this.boot = 0;
      this.lastButtonState = !this.hw.buttonDown();
      this.setState("ARMED"); this.showStatus();
      return;
    }
    this.checkButton(); this.checkKeypad(); this.checkSensor(); this.updateEntryDelay(); this.updateSound(); this.updateLEDs(); this.updateScreenTimers();
  };

  A.setState = function (s) {
    const sirenState = s === "ALERT" || s === "CONFIRM";
    if (this.sirenOn && !sirenState) { this.hw.noTone(); this.sirenOn = false; }
    if (s === "ALERT" && this.state !== "CONFIRM") { this.alertStart = this.ms(); this.resetRequested = false; }
    if (s === "ARMED") this.armedAt = this.ms();
    if (s === "ENTRY") { this.entryStart = this.ms(); this.lastWarnBeep = 0; }
    this.state = s; this.entered = ""; this.closeReadings = 0;
    this.hw.servo(s === "ARMED" || s === "ENTRY" ? 0 : 90);
    this.hw.onState(s);
  };
  A.isChangeState = function () { return CHANGE.includes(this.state); };

  // ---------- inputs ----------
  A.checkButton = function () {
    const reading = !this.hw.buttonDown();           // INPUT_PULLUP: pressed = LOW (false)
    if (reading !== this.lastButtonState && this.ms() - this.lastChange > 50) {
      this.lastChange = this.ms(); this.lastButtonState = reading;
      if (!reading) this.onButtonPress();
    }
  };
  A.onButtonPress = function () {
    switch (this.state) {
      case "DISARMED": this.setState("ARMED"); this.play(N.GOOD); this.showMessage("Button Pressed", "System Armed", 1500); break;
      case "ALERT": this.resetRequested = true; this.entered = ""; this.play(N.CLICK); this.showStatus(); break;
      default: this.play(N.DENY); this.showMessage("Button Locked", "Use the Code", 1500);
    }
  };
  A.checkKeypad = function () {
    const key = this.keys.shift();
    if (!key) return;
    if (this.lockedOut) { this.play(N.DENY); return; }
    this.lastKeyTime = this.ms(); this.play(N.CLICK);
    if (this.state === "CONFIRM") this.handleConfirmation(key); else this.handleCodeKey(key);
  };
  A.checkSensor = function () {
    if (this.state !== "ARMED") return;
    if (this.ms() - this.armedAt < S.EXIT_DELAY) return;
    if (this.ms() - this.lastSensorTime < S.SENSOR_INTERVAL) return;
    this.lastSensorTime = this.ms();
    const d = this.hw.distance();
    if (d > 0 && d < S.TRIGGER_DISTANCE_CM) {
      this.closeReadings++;
      if (this.closeReadings >= S.READINGS_TO_TRIGGER) { this.setState("ENTRY"); this.messageDuration = 0; this.showStatus(); this.hw.log("Motion! Entry countdown started"); }
    } else this.closeReadings = 0;
  };

  // ---------- keypad logic ----------
  A.handleCodeKey = function (key) {
    if (key === "*") {
      if (this.entered.length === 0 && this.isChangeState()) { this.setState("DISARMED"); this.showMessage("Code Change", "Cancelled", 1500); return; }
      this.entered = ""; this.showStatus(); return;
    }
    if (key === "A" && this.state === "DISARMED" && this.entered.length === 0) { this.setState("CHANGE_OLD"); this.messageDuration = 0; this.showStatus(); return; }
    if (key === "#") { if (this.entered.length > 0) this.submitCode(); return; }
    if (this.entered.length < S.MAX_CODE_LEN) { this.entered += key; this.messageDuration = 0; this.notifiedPending = false; this.showStatus(); }
  };
  A.submitCode = function () {
    const code = this.entered;
    this.entered = "";
    switch (this.state) {
      case "ALERT":
        if (code === S.ALERT_PASSWORD) { this.codeAccepted(); this.setState("CONFIRM"); this.showStatus(); }
        else if (this.resetRequested && code === this.armPassword) { this.codeAccepted(); this.setState("ARMED"); this.showMessage("Alarm Reset", "System Armed", 1500); }
        else this.wrongCode();
        break;
      case "DISARMED": case "ARMED": case "ENTRY":
        if (code === this.armPassword) {
          const arming = this.state === "DISARMED";
          this.codeAccepted(); this.setState(arming ? "ARMED" : "DISARMED");
          this.showMessage("Access Granted", arming ? "System Armed" : "System Disarmed", 1500);
        } else this.wrongCode();
        break;
      case "CHANGE_OLD":
        if (code === this.armPassword) { this.codeAccepted(); this.setState("CHANGE_NEW"); this.showStatus(); } else this.wrongCode();
        break;
      case "CHANGE_NEW":
        if (code.length < S.MIN_CODE_LEN || !/^[0-9]+$/.test(code)) { this.play(N.BAD); this.showMessage("Use 4-8 Digits", "Try Again", 1500); }
        else if (code === S.ALERT_PASSWORD) { this.play(N.BAD); this.showMessage("Can't Use That", "Try Again", 1500); }
        else { this.newCode = code; this.setState("CHANGE_REPEAT"); this.showStatus(); }
        break;
      case "CHANGE_REPEAT":
        if (code === this.newCode) { this.armPassword = this.newCode; this.saveCode(); this.play(N.GOOD); this.setState("DISARMED"); this.showMessage("Code Saved!", "New Code Active", 2000); }
        else { this.play(N.BAD); this.setState("CHANGE_NEW"); this.showMessage("No Match", "Start Again", 1500); }
        break;
    }
  };
  A.handleConfirmation = function (key) {
    if (key === "1") { this.setState("DISARMED"); this.play(N.GOOD); this.showMessage("False Alarm", "System Disarmed", 2000); }
    else if (key === "2") { this.setState("DISARMED"); this.showMessage("Calling 911...", "", 2000); this.notifiedPending = true; }
  };
  A.codeAccepted = function () { this.failedAttempts = 0; this.lockoutLevel = 0; this.play(N.GOOD); };
  A.wrongCode = function () {
    this.failedAttempts++; this.play(N.BAD);
    if (this.failedAttempts >= S.MAX_ATTEMPTS) {
      this.failedAttempts = 0;
      this.lockoutDuration = S.LOCKOUT_TIMES[this.lockoutLevel];
      if (this.lockoutLevel < S.LOCKOUT_TIMES.length - 1) this.lockoutLevel++;
      this.lockedOut = true; this.lockoutStart = this.ms();
      if (this.isChangeState()) this.setState("DISARMED");
      this.showMessage("Too Many Tries", "Locked " + this.lockoutDuration / 1000 + " sec", 2000);
    } else this.showMessage("Wrong Password", "Tries: " + this.failedAttempts + "/" + S.MAX_ATTEMPTS, 1500);
  };

  // ---------- the saved code (EEPROM) ----------
  A.loadCode = function () {
    const e = this.hw.eeprom.read();
    if (!e || e.magic !== 0x42) return;                       // nothing saved yet
    if (e.code.length < S.MIN_CODE_LEN || e.code.length > S.MAX_CODE_LEN || !/^[0-9]+$/.test(e.code)) return;
    this.armPassword = e.code;
  };
  A.saveCode = function () { this.hw.eeprom.write({ magic: 0x42, code: this.armPassword }); };

  // ---------- alarm, sound and LEDs ----------
  A.triggerAlert = function () { this.setState("ALERT"); this.notifiedPending = false; this.showMessage("!! ALERT !!", "Intruder Alert!", 3000); };
  A.updateEntryDelay = function () {
    if (this.state !== "ENTRY") return;
    const elapsed = this.ms() - this.entryStart;
    if (elapsed >= S.ENTRY_DELAY) { this.triggerAlert(); return; }
    const beepEvery = S.ENTRY_DELAY - elapsed < 3000 ? 250 : 1000;      // faster in the last 3 seconds
    if (this.melody === null && this.ms() - this.lastWarnBeep >= beepEvery) { this.lastWarnBeep = this.ms(); this.play(N.WARN); }
  };
  A.play = function (m) { this.melody = m; this.melodyIndex = 0; this.noteStart = this.ms(); this.hw.tone(m[0][0], m[0][1]); };
  A.updateSound = function () {
    if (this.state === "ALERT" || this.state === "CONFIRM") {       // siren: 600 -> 1600 -> 600 Hz every second
      this.melody = null;
      if (this.ms() - this.lastSirenUpdate >= 10) {
        this.lastSirenUpdate = this.ms();
        const phase = (this.ms() - this.alertStart) % 1000;
        this.hw.tone(phase < 500 ? 600 + phase * 2 : 600 + (1000 - phase) * 2);
        this.sirenOn = true;
      }
      return;
    }
    if (this.melody !== null && this.ms() - this.noteStart >= this.melody[this.melodyIndex][1] + 20) {
      this.melodyIndex++;
      if (this.melodyIndex >= this.melody.length) this.melody = null;
      else { this.noteStart = this.ms(); this.hw.tone(this.melody[this.melodyIndex][0], this.melody[this.melodyIndex][1]); }
    }
  };
  A.updateLEDs = function () {
    const blink = Math.floor(this.ms() / 250) % 2 === 1;
    const red = this.state === "ALERT" || this.state === "CONFIRM" || (this.state === "ENTRY" && blink);
    this.hw.led(this.state === "ARMED", red);
  };

  // ---------- the screen ----------
  A.printLine = function (row, text) {
    this.lines = this.lines || ["", ""];
    this.lines[row] = (text + " ".repeat(16)).slice(0, 16);
    this.hw.lcd(this.lines);
  };
  A.showMessage = function (l1, l2, ms) {
    this.printLine(0, l1); this.printLine(1, l2); this.messageStart = this.ms(); this.messageDuration = ms;
    this.hw.log(l1 + (l2 ? " · " + l2 : ""));
  };
  A.entrySecsLeft = function () { const e = this.ms() - this.entryStart; return e >= S.ENTRY_DELAY ? 0 : Math.floor((S.ENTRY_DELAY - e + 999) / 1000); };
  A.lockSecondsLeft = function () { const e = this.ms() - this.lockoutStart; return e >= this.lockoutDuration ? 0 : Math.floor((this.lockoutDuration - e + 999) / 1000); };
  A.topLine = function () {
    switch (this.state) {
      case "CONFIRM": return "1 = False Alarm";
      case "CHANGE_OLD": return "Change: Old Code";
      case "CHANGE_NEW": return "Change: New Code";
      case "CHANGE_REPEAT": return "Repeat New Code";
      case "ENTRY": return "Motion! " + this.entrySecsLeft() + "s left";
      case "ALERT": return "!! ALERT !!";
      case "ARMED": return this.lockedOut ? "System Locked" : "System Armed";
      default: return this.lockedOut ? "System Locked" : "System Disarmed";
    }
  };
  A.bottomLine = function () {
    if (this.state === "CONFIRM") return "2 = Real Threat";
    if (this.lockedOut) return "Wait " + this.lockSecondsLeft() + " sec";
    if (this.entered.length > 0) return "Code: " + (S.HIDE_CODE ? "*".repeat(this.entered.length) : this.entered);
    switch (this.state) {
      case "ALERT": return this.resetRequested ? "Code to Reset" : "Enter Alert Code";
      case "DISARMED": return "Code / A=Change";
      case "CHANGE_OLD": case "CHANGE_NEW": case "CHANGE_REPEAT": return "# = OK  * = Back";
      default: return "Enter Code";
    }
  };
  A.showStatus = function () { this.printLine(0, this.topLine()); this.printLine(1, this.bottomLine()); };
  A.updateScreenTimers = function () {
    if (this.messageDuration > 0 && this.ms() - this.messageStart >= this.messageDuration) {
      this.messageDuration = 0;
      if (this.notifiedPending) { this.notifiedPending = false; this.showMessage("Authorities", "Notified", 3000); }
      else this.showStatus();
    }
    if (this.entered.length > 0 && this.ms() - this.lastKeyTime >= S.ENTRY_TIMEOUT) { this.entered = ""; this.showStatus(); }   // half-typed code timed out
    if (this.lockedOut && this.ms() - this.lockoutStart >= this.lockoutDuration) { this.lockedOut = false; if (this.messageDuration === 0) this.showStatus(); }
    if ((this.lockedOut || this.state === "ENTRY") && this.messageDuration === 0 && this.ms() - this.lastRedraw >= 250) { this.lastRedraw = this.ms(); this.showStatus(); }
  };

  const api = { Alarm, S, N };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SecAlarm = api;
})(this);
