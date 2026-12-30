"""Decode a single mono 16 kHz PCM16 speech segment without writing audio."""
import sys
import numpy as np
import _pywhispercpp as w

samples = np.frombuffer(sys.stdin.buffer.read(), dtype="<i2").astype(np.float32) / 32768
context = w.whisper_context_default_params()
context.use_gpu = False
model = w.whisper_init_from_file_with_params("base.bin", context)
params = w.whisper_full_default_params(w.whisper_sampling_strategy.WHISPER_SAMPLING_GREEDY)
params.language = "cs"
params.n_threads = 2
params.no_context = True
# 50 encoder frames per second plus room for the end of the utterance.
params.audio_ctx = min(1500, max(320, (samples.size + 319) // 320 + 128))
params.print_progress = False
params.print_realtime = False
params.print_timestamps = False
if w.whisper_full(model, params, samples, samples.size):
    raise RuntimeError("Whisper failed")
for i in range(w.whisper_full_n_segments(model)):
    text = w.whisper_full_get_segment_text(model, i)
    print(text.decode() if isinstance(text, bytes) else text)
w.whisper_free(model)
