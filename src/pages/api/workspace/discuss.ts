import { z } from "zod";
import { route, validated } from "../../../modules/CoreModule/server/route";
import { json, readJson } from "../../../modules/CoreModule/server/http";
import { brainstorm } from "../../../modules/VoiceModule/server/summary";

const question = z.string().trim().min(1).max(12000);
export const POST = route(async ({ request }) => {
  const payload = validated(
    z.object({
      context: z.string().max(22000),
      question,
      brief: z.boolean(),
      history: z
        .array(z.object({ question, answer: z.string().max(650) }))
        .max(10),
    }),
    await readJson(request),
  );
  try {
    return json({ answer: await brainstorm(payload, request.signal) });
  } catch {
    return json(
      { error: "Hlasový pomocník neodpověděl. Zkus rozhovor znovu." },
      502,
    );
  }
});
