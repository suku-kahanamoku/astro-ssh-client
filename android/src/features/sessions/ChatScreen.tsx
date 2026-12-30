import { PromptField } from "./PromptField";
import { usageLabel } from "../../../../shared/business/usage";
import { SessionControls } from "./SessionControls";
import {
  mergeLatest,
  prependPage,
  messageKey,
  type Page as HistoryPage,
} from "../../../../shared/business/history";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, View } from "react-native";
import { useClient } from "../../core/connection";
import { running, validatePrompt, type Message } from "../../core/contracts";
import { keys, useDetail } from "../../core/queries";
import {
  Action,
  Copy,
  Heading,
  Notice,
  Page,
  StatePanel,
  StatusBadge,
  Surface,
  styles,
} from "../../ui/components";
import { useReader, VoicePanel } from "./Voice";
import { MessageCard } from "./MessageCard";
import { SessionActions } from "./SessionActions";

export function ChatScreen({
  id,
  project,
  submitted,
}: {
  id: string;
  project: string;
  submitted?: string;
}) {
  const client = useClient(),
    cache = useQueryClient(),
    detail = useDetail(id, project);
  const [prompt, setPrompt] = useState(""),
    [queued, setQueued] = useState(submitted === "yes");
  const [history, setHistory] = useState<HistoryPage>();
  const list = useRef<FlatList<Message>>(null),
    bottom = useRef(true);
  useEffect(() => {
    setHistory(undefined);
  }, [id, project]);
  useEffect(() => {
    const page = detail.data;
    if (page) setHistory((old) => mergeLatest(old, page));
  }, [detail.data, id, project]);
  const messages = history?.messages ?? [];
  const count = messages.length;
  useEffect(() => {
    if (queued) {
      const timer = setTimeout(() => setQueued(false), 5000);
      return () => clearTimeout(timer);
    }
  }, [queued]);
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: keys.detail(id, project) });
    void Promise.all([
      cache.invalidateQueries({ queryKey: keys.sessions }),
      cache.invalidateQueries({ queryKey: keys.stats }),
    ]);
  };
  const send = useMutation({
    mutationFn: (text: string) =>
      client.prompt(id, project, validatePrompt(text)),
    onSuccess: () => {
      setPrompt("");
      setQueued(true);
      bottom.current = true;
      refresh();
    },
  });
  const abort = useMutation({
    mutationFn: () => client.abort(id, project),
    onSuccess: () => {
      setQueued(false);
      refresh();
    },
  });
  const next = history?.nextCursor;
  const previous = useMutation({
    mutationFn: (cursor: string) =>
      client.detail(id, project, undefined, cursor),
    onSuccess: (page, cursor) => {
      bottom.current = false;
      setHistory((old) => prependPage(old, page, cursor));
    },
  });
  const status = detail.data?.status.type ?? "idle";
  const usage = useQuery({
    queryKey: ["chat-usage", id, project, running(status)],
    queryFn: ({ signal }) => client.usage(id, project, signal),
    enabled: !!detail.data,
    staleTime: 0,
    retry: false,
    refetchInterval: running(status) ? 30000 : 60000,
  });
  useEffect(() => {
    if (running(status)) setQueued(false);
  }, [status]);
  const voice = useReader(detail.data, async (text) => {
    if (!detail.data || detail.data.archived || send.isPending)
      throw Error("Relace není připravená.");
    const mode =
      running(status) || queued || detail.data.queue.length
        ? "queue"
        : "prompt";
    await client.voicePrompt(id, project, validatePrompt(text), mode);
    if (mode === "prompt") setQueued(true);
    refresh();
    return mode;
  });
  return (
    <Page>
      <KeyboardAvoidingView style={styles.page} behavior="height">
        <FlatList
          ref={list}
          data={messages}
          keyExtractor={messageKey}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
          renderItem={({ item }) => (
            <MessageCard message={item} reader={voice.reader} />
          )}
          ItemSeparatorComponent={() => <View style={styles.listGap} />}
          onScroll={({ nativeEvent }) => {
            bottom.current =
              nativeEvent.contentSize.height -
                nativeEvent.contentOffset.y -
                nativeEvent.layoutMeasurement.height <
              110;
          }}
          scrollEventThrottle={200}
          onContentSizeChange={() => {
            if (bottom.current && count)
              list.current?.scrollToEnd({ animated: false });
          }}
          ListHeaderComponent={
            <View style={{ marginBottom: 12 }}>
              <Heading
                title={detail.data?.session.title ?? "Detail relace"}
                eyebrow="Codex"
                subtitle={detail.data?.session.directory}
              />
              {detail.data && (
                <Copy muted>
                  {usage.isLoading
                    ? "Načítám limit účtu…"
                    : usageLabel(usage.data).full}
                </Copy>
              )}
              {detail.data && (
                <View style={styles.row}>
                  <StatusBadge value={status} />
                  <SessionControls
                    detail
                    id={id}
                    project={project}
                    title={detail.data.session.title}
                  />
                </View>
              )}
              <StatePanel
                loading={detail.isPending}
                error={detail.error}
                retry={() => void detail.refetch()}
              />
              {!detail.isPending && !detail.error && !count && (
                <Notice>Relace zatím neobsahuje žádné zprávy.</Notice>
              )}
              {submitted === "unconfirmed" && (
                <Notice error>
                  Doručení prvního promptu nebylo potvrzené. Zkontroluj historii
                  před opakováním.
                </Notice>
              )}
              {next && (
                <Action
                  label="Načíst starší zprávy"
                  secondary
                  busy={previous.isPending}
                  onPress={() => previous.mutate(next)}
                />
              )}
              {previous.error && (
                <Notice error>{previous.error.message}</Notice>
              )}
            </View>
          }
          ListFooterComponent={
            detail.data ? (
              <SessionActions
                detail={detail.data}
                client={client}
                project={project}
                id={id}
                refresh={refresh}
              />
            ) : null
          }
        />
        <Surface style={{ borderRadius: 0, gap: 8 }}>
          <VoicePanel {...voice} />
          <PromptField
            label="Prompt"
            value={prompt}
            onChangeText={(value) => {
              if (voice.state.conversation) voice.reader.stop();
              setPrompt(value);
            }}
            multiline
            maxLength={100000}
            placeholder="Napiš další zprávu…"
            style={{ minHeight: 56, maxHeight: 135, textAlignVertical: "top" }}
          />
          {(send.error || abort.error) && (
            <Notice error>{(send.error ?? abort.error)?.message}</Notice>
          )}
          {queued && !running(status) && <Notice>Čekám na spuštění…</Notice>}
          <View style={styles.row}>
            <Action
              label="Odeslat"
              disabled={
                !detail.data || !prompt.trim() || running(status) || queued
              }
              busy={send.isPending}
              onPress={() => send.mutate(prompt)}
            />
            {running(status) && (
              <Action
                label="Zastavit"
                secondary
                busy={abort.isPending}
                onPress={() => abort.mutate()}
              />
            )}
          </View>
        </Surface>
      </KeyboardAvoidingView>
    </Page>
  );
}
