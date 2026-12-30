// 50 ms mono frames, resampled from the browser's audio clock to 16 kHz.
class VoiceCapture extends AudioWorkletProcessor {
  frame = new Int16Array(800);
  offset = 0;
  clock = 0;
  sum = 0;
  count = 0;
  constructor() {
    super();
    this.port.onmessage = () => {
      this.stopped = true;
    };
  }
  process(inputs) {
    if (this.stopped) return false;
    const samples = inputs[0]?.[0];
    if (!samples) return true;
    for (const sample of samples) {
      this.sum += sample;
      this.count++;
      this.clock += 16000;
      if (this.clock < sampleRate) continue;
      this.clock -= sampleRate;
      this.frame[this.offset++] =
        Math.max(-1, Math.min(1, this.sum / this.count)) * 32767;
      this.count = this.sum = 0;
      if (this.offset === this.frame.length) {
        this.port.postMessage(this.frame);
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor("voice-capture", VoiceCapture);
