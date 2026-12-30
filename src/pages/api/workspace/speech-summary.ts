import { z } from "zod";
import { route, validated } from "../../../modules/CoreModule/server/route";
import { json, readJson } from "../../../modules/CoreModule/server/http";
import { summarize } from "../../../modules/VoiceModule/server/summary";

export const POST = route(async ({ request }) => {
  const { input } = validated(
    z.object({ input: z.string().trim().min(1).max(60000) }),
    await readJson(request, 250000),
  );
  try {
    return json({ text: await summarize(input, request.signal) });
  } catch {
    return json({ error: "Stručnou odpověď se nepodařilo připravit." }, 502);
  }
});
