import { turnRepository } from "../repositories/turns";
import type { CodexThread } from "../../../CodexModule/server/protocol";
import {
  assertSession,
  WorkspaceError,
  type Project,
} from "../../../CoreModule/contracts";
import type { codex } from "../../../CodexModule/server/codex";
import type { historyRepository } from "../repositories/history";
import { config } from "../../../CoreModule/server/config";
import { under } from "./session-index";
export const missing = () =>
  new WorkspaceError(404, "Relace nepatří do vybraného projektu.");
export function sessionAccess(
  call: typeof codex.call,
  inventory: () => Promise<Project[]>,
  historical: Project,
  archive: ReturnType<typeof historyRepository>,
) {
  const readTurns = turnRepository(call);
  async function project(id: unknown, allowRoot = false) {
    if ((allowRoot || config.managed) && id === historical.id)
      return historical;
    const item = (await inventory()).find((p) => p.id === id);
    if (!item) throw new WorkspaceError(404, "Projekt nebyl nalezen.");
    return item;
  }
  async function owned(
    id: string,
    projectId: unknown,
    turns: boolean | { limit: number; before?: string } = false,
  ) {
    assertSession(id);
    const scope = await project(projectId, true);
    if (id.startsWith("ses_")) {
      const entry = archive.get(id);
      if (!entry || !under(entry.session.directory, scope.directory))
        throw missing();
      return { entry, thread: undefined };
    }
    const { thread } = await call("thread/read", {
      threadId: id,
      includeTurns: turns === true,
    });
    if (thread?.id !== id || !under(thread.cwd, scope.directory))
      throw missing();
    const metadata = thread as CodexThread;
    if (typeof turns === "object" && !metadata.turns?.length) {
      try {
        const page = await readTurns(metadata, turns);
        if (
          !turns.before &&
          metadata.status?.type === "active" &&
          !page.some((turn) => turn.status === "inProgress")
        )
          return readFull(id, scope.directory);
        return { thread: { ...metadata, turns: page }, entry: undefined };
      } catch (error) {
        if (
          error instanceof WorkspaceError &&
          /method not found|unsupported method|unknown method/i.test(
            error.message,
          )
        )
          return readFull(id, scope.directory);
        throw error;
      }
    }
    return { thread: metadata, entry: undefined };
  }
  async function readFull(id: string, base: string) {
    const { thread } = await call("thread/read", {
      threadId: id,
      includeTurns: true,
    });
    if (thread?.id !== id || !under(thread.cwd, base)) throw missing();
    return { thread: thread as CodexThread, entry: undefined };
  }

  return { project, owned };
}
