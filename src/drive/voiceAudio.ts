export class DriveVoiceAudio {
  onOutputLevel?: (level: number) => void;
  onPlaybackIdle?: () => void;
  private context?: AudioContext;
  private module?: Promise<void>;
  private stream?: MediaStream;
  private capture?: AudioWorkletNode;
  private input?: MediaStreamAudioSourceNode;
  private silence?: GainNode;
  private analyser?: AnalyserNode;
  private meter?: number;
  private sources = new Set<AudioBufferSourceNode>();
  private nextStart = 0;
  private captureGeneration = 0;

  async unlock() {
    this.context ??= new AudioContext({ sampleRate: 24000 });
    await this.context.resume();
    if (this.context.state !== "running") throw new Error("Atlas audio needs a Start drive gesture.");
  }

  async startCapture(onFrame: (frame: ArrayBuffer) => void, onLevel: (level: number) => void) {
    this.stopCapture();
    const generation = this.captureGeneration;
    await this.unlock();
    if (generation !== this.captureGeneration) return;
    const context = this.context!;
    if (!navigator.mediaDevices?.getUserMedia || !context.audioWorklet) {
      throw new Error("Atlas needs a secure browser with microphone and AudioWorklet support.");
    }
    this.module ??= context.audioWorklet.addModule(new URL("./pcm-capture.worklet.js", import.meta.url).href);
    try { await this.module; }
    catch (error) { this.module = undefined; throw error; }
    if (generation !== this.captureGeneration) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    if (generation !== this.captureGeneration) { stream.getTracks().forEach(track => track.stop()); return; }
    this.stream = stream;
    this.input = context.createMediaStreamSource(stream);
    this.capture = new AudioWorkletNode(context, "atlas-pcm-capture", { channelCount: 1, channelCountMode: "explicit" });
    this.capture.port.onmessage = (event: MessageEvent<{ pcm: ArrayBuffer; level: number }>) => {
      if (generation !== this.captureGeneration) return;
      onLevel(event.data.level);
      onFrame(event.data.pcm);
    };
    this.silence = context.createGain();
    this.silence.gain.value = 0;
    this.input.connect(this.capture).connect(this.silence).connect(context.destination);
  }

  get playing() { return this.sources.size > 0; }

  play(pcm: ArrayBuffer) {
    const context = this.context;
    if (!context || context.state !== "running") throw new Error("Atlas playback is unavailable.");
    if (!pcm.byteLength || pcm.byteLength % 2) throw new Error("Invalid Atlas PCM16 audio.");
    const buffer = context.createBuffer(1, pcm.byteLength / 2, 24000);
    const samples = buffer.getChannelData(0);
    const view = new DataView(pcm);
    for (let index = 0; index < samples.length; index++) samples[index] = view.getInt16(index * 2, true) / 32768;
    const start = Math.max(context.currentTime + 0.02, this.nextStart);
    if (start + buffer.duration - context.currentTime > 30) throw new Error("Atlas playback queue exceeded 30 seconds.");
    this.analyser ??= context.createAnalyser();
    if (!this.playing) this.analyser.connect(context.destination);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser);
    this.sources.add(source);
    source.onended = () => {
      source.disconnect();
      this.sources.delete(source);
      if (!this.playing) {
        this.stopMeter();
        this.analyser?.disconnect();
        this.onPlaybackIdle?.();
      }
    };
    this.nextStart = start + buffer.duration;
    source.start(start);
    if (!this.meter) {
      const waveform = new Float32Array(this.analyser.fftSize);
      this.meter = window.setInterval(() => {
        this.analyser!.getFloatTimeDomainData(waveform);
        const energy = waveform.reduce((sum, value) => sum + value * value, 0) / waveform.length;
        this.onOutputLevel?.(Math.min(1, Math.sqrt(energy) * 4));
      }, 40);
    }
  }

  stopPlayback() {
    for (const source of this.sources) { source.onended = null; source.stop(); source.disconnect(); }
    this.sources.clear();
    this.nextStart = 0;
    this.analyser?.disconnect();
    this.stopMeter();
  }

  stopCapture() {
    this.captureGeneration++;
    if (this.capture) { this.capture.port.onmessage = null; this.capture.port.close(); this.capture.disconnect(); }
    this.input?.disconnect();
    this.silence?.disconnect();
    this.stream?.getTracks().forEach(track => track.stop());
    this.capture = undefined;
    this.input = undefined;
    this.silence = undefined;
    this.stream = undefined;
  }

  private stopMeter() {
    clearInterval(this.meter);
    this.meter = undefined;
    this.onOutputLevel?.(0);
  }

  dispose() {
    this.stopCapture();
    this.stopPlayback();
    this.onPlaybackIdle = undefined;
    this.onOutputLevel = undefined;
    const context = this.context;
    this.context = undefined;
    this.module = undefined;
    if (context) void context.close().catch(error => console.warn("Atlas audio shutdown failed", error));
  }
}
