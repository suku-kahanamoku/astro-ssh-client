import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useClient } from "../../core/connection";
import { keys } from "../../core/queries";
import { memo } from "react";
import { router } from "expo-router";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import { running, type SessionRow } from "../../core/contracts";
import { Copy, StatusBadge, Surface, styles } from "../../ui/components";
import { useTheme } from "../../ui/theme";

const when = new Intl.DateTimeFormat("cs-CZ", {
  dateStyle: "short",
  timeStyle: "short",
});
export const SessionCard = memo(function SessionCard({
  session,
}: {
  session: SessionRow;
}) {
  const { colors } = useTheme();
  const client = useClient(),
    cache = useQueryClient();
  const title = session.title || "Relace bez názvu";
  const remove = useMutation({
    mutationFn: () => client.deleteSession(session.id, session.projectId),
    onSuccess: () =>
      Promise.all([
        cache.invalidateQueries({ queryKey: keys.sessions }),
        cache.invalidateQueries({ queryKey: keys.stats }),
      ]),
    onError: (error) =>
      Alert.alert("Relaci se nepodařilo smazat", error.message),
  });
  const confirmDelete = () =>
    Alert.alert(
      `Smazat relaci „${title}“?`,
      session.id.startsWith("ses_")
        ? "Smazání je nevratné."
        : "Smažou se i podřízené relace. Smazání je nevratné.",
      [
        { text: "Zrušit", style: "cancel" },
        {
          text: "Smazat",
          style: "destructive",
          onPress: () => remove.mutate(),
        },
      ],
    );
  return (
    <Surface style={[styles.row, { flexWrap: "nowrap" }]}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={title}
        onPress={() =>
          router.push({
            pathname: "/ai/[id]",
            params: { id: session.id, project: session.projectId },
          })
        }
        style={({ pressed }) => ({
          flex: 1,
          gap: 7,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <View style={[styles.row, { flexWrap: "nowrap" }]}>
          {running(session.status) && (
            <ActivityIndicator
              size="small"
              color={colors.primary}
              accessible={false}
            />
          )}
          <Copy numberOfLines={2} style={{ flex: 1, fontWeight: "800" }}>
            {title}
          </Copy>
        </View>
        <Copy muted numberOfLines={1}>
          {session.projectName}
        </Copy>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <StatusBadge value={session.status} />
          {session.time?.updated && (
            <Copy muted style={{ fontSize: 13 }}>
              {when.format(session.time.updated)}
            </Copy>
          )}
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Smazat relaci ${title}`}
        disabled={remove.isPending}
        onPress={confirmDelete}
        style={{
          minHeight: 48,
          minWidth: 48,
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        {remove.isPending ? (
          <ActivityIndicator color={colors.danger} />
        ) : (
          <Copy style={{ color: colors.danger, fontWeight: "700" }}>
            Smazat
          </Copy>
        )}
      </Pressable>
    </Surface>
  );
});
