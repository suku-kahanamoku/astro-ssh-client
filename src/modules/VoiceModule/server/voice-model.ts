type Candidate = {
  model: string;
  hidden?: boolean;
  supportedReasoningEfforts?: { reasoningEffort: string }[];
};

// Ordered by mean end-to-end time for two short Czech voice questions.
const latencyOrder = [
  "gpt-6-sol",
  "gpt-5.6-luna",
  "gpt-6-luna",
  "gpt-6.1-terra",
  "gpt-6.2-sol",
  "gpt-6.2-astra",
  "gpt-6.3-astra",
  "gpt-6.1-sol",
  "gpt-6-astra",
];

export function voiceChoice(models: Candidate[]) {
  const visible = models.filter((m) => !m.hidden);
  const ordered = [
    ...new Set([...latencyOrder, ...visible.map((m) => m.model)]),
  ];
  for (const name of ordered) {
    const model = visible.find((m) => m.model === name);
    if (!model) continue;
    const effort = ["none", "minimal", "low", "medium", "high", "xhigh"].find(
      (level) =>
        model.supportedReasoningEfforts?.some(
          (e) => e.reasoningEffort === level,
        ),
    );
    if (effort) return { model: name, effort };
  }
  return { model: undefined, effort: "low" };
}
