import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import type { PromptSettings } from "../contracts";

export interface QueuedPrompt {
  id: string;
  threadId: string;
  projectId: string;
  text: string;
  settings: PromptSettings;
  dispatched?: boolean;
}

export function promptQueue(file: string) {
  let snapshot: QueuedPrompt[] | undefined;
  function read() {
    if (!snapshot) {
      try {
        snapshot = JSON.parse(readFileSync(file, "utf8")) as QueuedPrompt[];
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        snapshot = [];
      }
    }
    return snapshot;
  }
  return {
    read,
    update(change: (entries: QueuedPrompt[]) => QueuedPrompt[]) {
      const current = read();
      const next = change(current);
      if (next === current) return;
      const temp = file + "." + randomUUID();
      try {
        writeFileSync(temp, JSON.stringify(next), { mode: 0o600, flag: "wx" });
        renameSync(temp, file);
        snapshot = next;
      } finally {
        rmSync(temp, { force: true });
      }
    },
  };
}
