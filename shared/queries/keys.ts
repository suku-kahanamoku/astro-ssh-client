export const keys = {
  projects: ["projects"] as const,
  sessions: ["sessions"] as const,
  stats: ["stats"] as const,
  models: ["models"] as const,
  details: ["session"] as const,
  detail: (id: string, project: string) => ["session", id, project] as const,
  project: (id: string) => ["projects", id] as const,
};
