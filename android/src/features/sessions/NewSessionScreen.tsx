import { PromptField } from "./PromptField";
import { useProjectSearch } from "../projects/useProjectSearch";
import { router } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { FlatList, Keyboard, KeyboardAvoidingView, View } from "react-native";
import { useClient } from "../../core/connection";
import { formSessionPayload } from "../../core/contracts";
import { keys, useProjects } from "../../core/queries";
import {
  Action,
  Copy,
  Heading,
  Notice,
  Page,
  StatePanel,
  styles,
} from "../../ui/components";
export function NewSessionScreen() {
  const projects = useProjects(),
    client = useClient(),
    cache = useQueryClient();
  const search = useProjectSearch(projects.data);
  const [selected, setSelected] = useState(""),
    [prompt, setPrompt] = useState("");
  const start = useMutation({
    mutationFn: () => client.create(formSessionPayload(selected, prompt)),
    onSuccess: (s) => {
      void Promise.all([
        cache.invalidateQueries({ queryKey: keys.sessions }),
        cache.invalidateQueries({ queryKey: keys.stats }),
      ]);
      router.replace({
        pathname: "/ai/[id]",
        params: {
          id: s.id,
          project: s.projectId,
          submitted: s.unconfirmed ? "unconfirmed" : "yes",
        },
      });
    },
  });
  return (
    <Page>
      <KeyboardAvoidingView style={styles.page} behavior="height">
        <FlatList
          data={search.results}
          keyExtractor={(p) => p.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
          ItemSeparatorComponent={() => <View style={styles.listGap} />}
          ListHeaderComponent={
            <View style={{ gap: 10, marginBottom: 14 }}>
              <Heading
                title="Nová relace"
                subtitle="Vyber jeden projekt a zadej první prompt."
              />
              <Copy style={{ fontWeight: "700" }}>
                Projekt:{" "}
                {projects.data?.find((p) => p.id === selected)?.relative ??
                  "zatím nevybraný"}
              </Copy>
              <PromptField
                label="První prompt"
                value={prompt}
                onChangeText={setPrompt}
                multiline
                maxLength={100000}
                placeholder="Co má Codex udělat?"
                style={{ minHeight: 100, textAlignVertical: "top" }}
              />
              {start.error && <Notice error>{start.error.message}</Notice>}
              <Action
                label="Spustit relaci"
                disabled={!selected || !prompt.trim()}
                busy={start.isPending}
                onPress={() => start.mutate()}
              />
              {search.field}
            </View>
          }
          ListEmptyComponent={
            <StatePanel
              loading={projects.isPending}
              error={projects.error}
              empty="Nebyly nalezeny projekty."
              retry={() => void projects.refetch()}
            />
          }
          renderItem={({ item }) => (
            <Action
              label={item.relative}
              secondary={selected !== item.id}
              accessibilityState={{ selected: selected === item.id }}
              onPress={() => {
                setSelected(item.id);
                Keyboard.dismiss();
              }}
            />
          )}
        />
      </KeyboardAvoidingView>
    </Page>
  );
}
