import { voiceWorker } from "../../../modules/VoiceModule/server/worker";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { route, validated } from "../../../modules/CoreModule/server/route";
import { json, readJson } from "../../../modules/CoreModule/server/http";
import { z } from "zod";

const cwd = resolve(".voice");
const enabled = ["runtime/piper_tts", "voice.onnx", "voice.onnx.json"].every(
  (name) => existsSync(resolve(cwd, name)),
);

export const GET = route(async () => json({ enabled }));
export const POST = route(async ({ request }) => {
  if (!enabled) return json({ error: "Místní AI hlas není nastaven." }, 503);
  const payload = validated(
    z.object({
      input: z.string().trim().min(1).max(140),
      speed: z.number().min(0.8).max(1.5),
    }),
    await readJson(request, 2048),
  );
  const audio = await voiceWorker(
    "synthesize.py",
    JSON.stringify(payload),
    request.signal,
  );
  if (audio.length <= 44) return json({ error: "Chybí zvuk odpovědi." }, 502);
  return json({ audio: "data:audio/wav;base64," + audio.toString("base64") });
});
