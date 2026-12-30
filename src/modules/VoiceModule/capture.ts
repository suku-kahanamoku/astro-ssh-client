import { api } from "../CoreModule/client/api";

const modules = new WeakMap<AudioContext, Promise<void>>();
async function record(
  ctx: AudioContext,
  stream: MediaStream,
  signal: AbortSignal,
  preview: (text: string, finish?: () => void) => void,
) {
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "voice-capture");
  const frames: Int16Array[] = [];
  let voiced = 0,
    quiet = 0;
  const track = stream.getAudioTracks()[0];
  let finish!: () => void;
  try {
    await new Promise<void>((resolve, reject) => {
      finish = resolve;
      signal.addEventListener("abort", finish, { once: true });
      track.onended = () => reject(Error("Mikrofon byl odpojen."));
      node.onprocessorerror = () => reject(Error("Zpracování zvuku selhalo."));
      node.port.onmessage = ({ data }: MessageEvent<Int16Array>) => {
        frames.push(data);
        let energy = 0;
        for (const v of data) energy += v * v;
        if (energy / data.length > 380 ** 2) {
          voiced++;
          quiet = 0;
        } else quiet++;
        // Keep a short lead-in and discard isolated clicks.
        if (voiced < 3 && quiet >= 6) {
          frames.splice(0, frames.length - 6);
          voiced = 0;
        }
        if ((voiced >= 3 && quiet >= 15) || frames.length >= 480) resolve();
      };
      source.connect(node).connect(ctx.destination);
      preview("", finish);
    });
  } finally {
    signal.removeEventListener("abort", finish);
    track.onended = null;
    source.disconnect();
    node.disconnect();
    node.port.postMessage("stop");
    node.port.close();
  }
  if (signal.aborted || voiced < 3 || frames.length < 4) return "";
  return btoa(
    frames
      .map((f) => String.fromCharCode(...new Uint8Array(f.buffer)))
      .join(""),
  );
}

export async function capture(
  ctx: AudioContext | undefined,
  signal: AbortSignal,
  preview: (text: string, finish?: () => void) => void,
) {
  if (!ctx?.audioWorklet || !navigator.mediaDevices?.getUserMedia)
    throw Error("Rozhovor vyžaduje HTTPS a podporu mikrofonu.");
  if (!modules.has(ctx))
    modules.set(
      ctx,
      ctx.audioWorklet.addModule("/voice-capture.js").catch((e) => {
        modules.delete(ctx);
        throw e;
      }),
    );
  await modules.get(ctx);
  signal.throwIfAborted();
  const stream = await navigator.mediaDevices
    .getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })
    .catch(() => {
      throw Error("Povol přístup k mikrofonu a zkus to znovu.");
    });
  let pcm;
  try {
    signal.throwIfAborted();
    pcm = await record(ctx, stream, signal, preview);
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
  if (!pcm) return "";
  preview("");
  const { text } = await api<{ text: string }>("listen", { pcm }, signal);
  if (!text.trim()) throw Error("Nerozumím. Zkus to prosím znovu.");
  return text;
}
