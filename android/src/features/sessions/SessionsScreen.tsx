import { router } from "expo-router";
import { FlatList, View } from "react-native";
import { useState, useEffect } from "react";
import { useSessionEvents, useSessions } from "../../core/queries";
import {
  Action,
  Field,
  Heading,
  Page,
  StatePanel,
  styles,
} from "../../ui/components";
import { SessionCard } from "./SessionCard";
export function SessionsScreen() {
  useSessionEvents();
  const [input, setInput] = useState(""),
    [query, setQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(
      () => setQuery(input.trim().length >= 3 ? input.trim() : ""),
      250,
    );
    return () => clearTimeout(t);
  }, [input]);
  const data = useSessions(undefined, query);
  return (
    <Page>
      <FlatList
        keyboardShouldPersistTaps="handled"
        onEndReached={() => {
          if (data.hasNextPage && !data.isFetching) void data.fetchNextPage();
        }}
        data={data.data ?? []}
        keyExtractor={(row) => row.id}
        contentContainerStyle={styles.content}
        renderItem={({ item }) => <SessionCard session={item} />}
        ItemSeparatorComponent={() => <View style={styles.listGap} />}
        ListHeaderComponent={
          <View style={{ marginBottom: 12 }}>
            <Heading
              title="AI relace"
              eyebrow="Codex"
              subtitle="Otevři existující chat nebo vytvoř novou relaci ve vybraném projektu."
            />
            <Action
              label="Nová relace"
              onPress={() => router.push("/ai/new")}
            />
            <Field
              label="Hledat relace"
              placeholder="Název nebo projekt (min. 3 znaky)"
              maxLength={200}
              value={input}
              onChangeText={setInput}
            />
          </View>
        }
        ListEmptyComponent={
          <StatePanel
            loading={data.isPending}
            error={data.error}
            empty="Žádné AI relace."
            retry={() => void data.refetch()}
          />
        }
        refreshing={data.isRefetching}
        onRefresh={() => void data.refetch()}
      />
    </Page>
  );
}
