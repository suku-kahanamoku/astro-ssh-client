import { z } from "zod";
import { route, validated } from "../../../modules/CoreModule/server/route";
import { json, readJson } from "../../../modules/CoreModule/server/http";
import { voiceWorker } from "../../../modules/VoiceModule/server/worker";

export const POST = route(async ({ request }) => {
  const { pcm } = validated(
    z.object({
      pcm: z
        .string()
        .max(1100000)
        .regex(/^[A-Za-z0-9+/]+={0,2}$/),
    }),
    await readJson(request, 1100100),
  );
  const input = Buffer.from(pcm, "base64");
  if (input.length < 6400 || input.length % 2 || input.length > 800000)
    return json({ error: "Neplatná délka zvuku." }, 400);
  const text = (await voiceWorker("transcribe.py", input, request.signal))
    .toString()
    .trim();
  return json({ text });
});
