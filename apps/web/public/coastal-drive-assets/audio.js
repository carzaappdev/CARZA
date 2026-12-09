'use strict';

// Audio starts only after a player gesture, including on iOS.
class DriveAudio {
  constructor() {
    this.context = null;
    this.muted = false;
    this.active = false;
  }

  async unlock() {
    try {
      if (!this.context) this.create();
      if (this.context.state === 'suspended') await this.context.resume();
      return this.context.state === 'running';
    } catch {
      return false;
    }
  }

  create() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) throw new Error('Audio unavailable');
    const context = new Audio();
    this.context = context;
    this.master = context.createGain();
    this.master.gain.value = 0;
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -18;
    limiter.ratio.value = 6;
    this.master.connect(limiter);
    limiter.connect(context.destination);

    this.engine = context.createOscillator();
    this.engine.type = 'sawtooth';
    this.engine.frequency.value = 45;
    this.engineFilter = context.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 240;
    const engineGain = context.createGain();
    engineGain.gain.value = .14;
    this.engine.connect(this.engineFilter);
    this.engineFilter.connect(engineGain);
    engineGain.connect(this.master);
    this.engine.start();

    this.bass = context.createOscillator();
    this.bass.type = 'triangle';
    const bassGain = context.createGain();
    bassGain.gain.value = .16;
    this.bass.connect(bassGain);
    bassGain.connect(this.master);
    this.bass.start();

    this.noiseBuffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const samples = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    const air = context.createBufferSource();
    air.buffer = this.noiseBuffer;
    air.loop = true;
    const airFilter = context.createBiquadFilter();
    airFilter.type = 'lowpass';
    airFilter.frequency.value = 420;
    this.airGain = context.createGain();
    this.airGain.gain.value = 0;
    air.connect(airFilter);
    airFilter.connect(this.airGain);
    this.airGain.connect(this.master);
    air.start();
  }

  update(speed, active, muted, model) {
    this.active = active;
    this.muted = muted;
    if (!this.context) return;
    const time = this.context.currentTime;
    this.master.gain.setTargetAtTime(active && !muted ? .48 : 0, time, .05);
    const pitch = [1.17, 1.24, .96][model];
    this.engine.frequency.setTargetAtTime((39 + speed * 1.35) * pitch, time, .1);
    this.bass.frequency.setTargetAtTime((25 + speed * .57) * pitch, time, .12);
    this.engineFilter.frequency.setTargetAtTime(230 + Math.min(speed, 180) * 5, time, .15);
    this.airGain.gain.setTargetAtTime(Math.min(.095, speed * .0005), time, .12);
  }

  noise(duration, frequency, level, direction = 0) {
    if (!this.context || this.muted || !this.active) return;
    const context = this.context;
    const time = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    filter.Q.value = .7;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(.001, time);
    envelope.gain.exponentialRampToValueAtTime(level, time + .04);
    envelope.gain.exponentialRampToValueAtTime(.001, time + duration);
    source.connect(filter);
    filter.connect(envelope);
    let pan;
    if (context.createStereoPanner) {
      pan = context.createStereoPanner();
      pan.pan.value = direction;
      envelope.connect(pan);
      pan.connect(this.master);
    } else {
      envelope.connect(this.master);
    }
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      envelope.disconnect();
      if (pan) pan.disconnect();
    };
    source.start();
    source.stop(time + duration + .05);
  }

  nearMiss(direction) {
    this.noise(.43, 1200, .65, direction);
  }

  crash() {
    if (!this.context || this.muted || !this.active) return;
    this.noise(.42, 220, 1.1);
    this.noise(.72, 1950, .35);
    const context = this.context;
    const time = context.currentTime;
    const squeal = context.createOscillator();
    const envelope = context.createGain();
    squeal.type = 'triangle';
    squeal.frequency.setValueAtTime(1250, time);
    squeal.frequency.exponentialRampToValueAtTime(430, time + .5);
    envelope.gain.setValueAtTime(.13, time);
    envelope.gain.exponentialRampToValueAtTime(.001, time + .55);
    squeal.connect(envelope);
    envelope.connect(this.master);
    squeal.onended = () => { squeal.disconnect(); envelope.disconnect(); };
    squeal.start();
    squeal.stop(time + .6);
  }
}
