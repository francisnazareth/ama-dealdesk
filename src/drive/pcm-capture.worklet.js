export class Pcm24Encoder {
  constructor(inputRate, onFrame) {
    this.inputRate = inputRate;
    this.onFrame = onFrame;
    this.inputIndex = 0;
    this.outputIndex = 0;
    this.previous = 0;
    this.offset = 0;
    this.energy = 0;
    this.frame = new DataView(new ArrayBuffer(1920));
  }

  push(samples) {
    for (const current of samples) {
      let outputAt = this.outputIndex * this.inputRate / 24000;
      while (outputAt <= this.inputIndex) {
        const fraction = outputAt - this.inputIndex + 1;
        const sample = Math.max(-1, Math.min(1, this.previous + (current - this.previous) * fraction));
        this.frame.setInt16(this.offset * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
        this.energy += sample * sample;
        if (++this.offset === 960) {
          this.onFrame(this.frame.buffer, Math.min(1, Math.sqrt(this.energy / 960) * 4));
          this.frame = new DataView(new ArrayBuffer(1920));
          this.offset = 0;
          this.energy = 0;
        }
        this.outputIndex++;
        outputAt = this.outputIndex * this.inputRate / 24000;
      }
      this.previous = current;
      this.inputIndex++;
    }
  }
}

if (typeof registerProcessor === "function") {
  class CaptureProcessor extends AudioWorkletProcessor {
    constructor() {
      super();
      this.encoder = new Pcm24Encoder(sampleRate, (pcm, level) => {
        this.port.postMessage({ pcm, level }, [pcm]);
      });
    }

    process(inputs) {
      if (inputs[0]?.[0]) this.encoder.push(inputs[0][0]);
      return true;
    }
  }
  registerProcessor("atlas-pcm-capture", CaptureProcessor);
}
