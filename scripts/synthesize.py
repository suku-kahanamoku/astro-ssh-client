import resource
import io
import json
import sys
import wave
import numpy as np
import onnxruntime as ort
from piper_tts import PiperVoice, PiperConfig, SynthesisConfig

# Bound virtual memory independently of the web server.
resource.setrlimit(resource.RLIMIT_AS, (432 << 20, 432 << 20))
ort.disable_telemetry_events()
options = ort.SessionOptions()
options.intra_op_num_threads = 2
options.inter_op_num_threads = 1
options.enable_cpu_mem_arena = False
options.enable_mem_pattern = False
options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_DISABLE_ALL
session = ort.InferenceSession("voice.onnx", options, providers=["CPUExecutionProvider"])
with open("voice.onnx.json", encoding="utf-8") as file:
    voice = PiperVoice(session, PiperConfig.from_dict(json.load(file)))
request = json.load(sys.stdin)
audio = io.BytesIO()
config = SynthesisConfig(length_scale=1 / request["speed"])
with wave.open(audio, "wb") as wav:
    wav.setparams((1, 2, voice.config.sample_rate, 0, "NONE", "NONE"))
    for sentence in voice.phonemize(request["input"]):
        # Split after phonemization because numbers can expand to many words.
        while sentence:
            n = len(sentence)
            if n > 36:
                n = next((i + 1 for i in range(35, 14, -1) if sentence[i] == " "), 36)
            ids = voice.phonemes_to_ids(sentence[:n])
            sentence = sentence[n:]
            samples = voice.phoneme_ids_to_audio(ids, config)
            peak = max(0.01, abs(samples).max())
            # Keep consonants and short natural gaps, trim long model padding.
            audible = np.flatnonzero(np.abs(samples) > peak * 0.003)
            if audible.size:
                pad = voice.config.sample_rate // 40
                samples = samples[max(0, audible[0] - pad):audible[-1] + pad + 1]
            wav.writeframes((samples * (30000 / peak)).astype("<i2").tobytes())
        wav.writeframes(bytes(1600))
sys.stdout.buffer.write(audio.getvalue())
