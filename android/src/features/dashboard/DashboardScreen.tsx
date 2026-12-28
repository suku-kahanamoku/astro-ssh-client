import { SectionList, View } from "react-native";
import { useStats, useSessions, useSessionEvents } from "../../core/queries";
import { type SessionRow } from "../../core/contracts";
import {
  Action,
  Copy,
  Heading,
  Page,
  StatePanel,
  Surface,
  styles,
} from "../../ui/components";
import { SessionCard } from "../sessions/SessionCard";

type Row = { key: string; session?: SessionRow };
export function DashboardScreen() {
  useSessionEvents();
  const active = useSessions("running"),
    idle = useSessions("idle"),
    stats = useStats();
  const sections = [
    { title: "Běžící relace", count: stats.data?.running, list: active },
    { title: "Dokončené a neaktivní", count: stats.data?.idle, list: idle },
  ].map((s) => ({
    ...s,
    data: s.list.data?.length
      ? s.list.data.map((session) => ({ key: session.id, session }) as Row)
      : [{ key: s.title } as Row],
  }));
  const refresh = () => {
    void stats.refetch();
    void active.refetch();
    void idle.refetch();
  };
  return (
    <Page>
      <SectionList
        sections={sections}
        keyExtractor={(item) => item.key}
        contentContainerStyle={styles.content}
        stickySectionHeadersEnabled={false}
        onRefresh={refresh}
        refreshing={stats.isRefetching}
        ListHeaderComponent={
          <>
            <Heading
              title="Dashboard"
              eyebrow="Contabo Workspace"
              subtitle="Přehled Codex a práce na serveru."
            />
            <View style={[styles.row, { marginBottom: 12 }]}>
              {[
                ["Běží", stats.data?.running],
                ["Neaktivní", stats.data?.idle],
                ["Projekty", stats.data?.projects],
              ].map(([label, value]) => (
                <Surface key={label} style={{ flex: 1, minWidth: 88 }}>
                  <Copy muted style={{ fontSize: 13 }}>
                    {label}
                  </Copy>
                  <Copy
                    style={{ fontSize: 25, fontWeight: "800", lineHeight: 31 }}
                  >
                    {value ?? "–"}
                  </Copy>
                </Surface>
              ))}
            </View>
            <StatePanel
              loading={stats.isPending}
              error={stats.error}
              retry={refresh}
            />
          </>
        }
        renderSectionHeader={({ section }) => (
          <Copy
            accessibilityRole="header"
            style={{ fontWeight: "800", fontSize: 19, marginVertical: 8 }}
          >
            {section.title} · {section.count}
          </Copy>
        )}
        renderSectionFooter={({ section }) =>
          section.list.hasNextPage ? (
            <Action
              label="Načíst další"
              secondary
              busy={section.list.isFetchingNextPage}
              onPress={() => void section.list.fetchNextPage()}
            />
          ) : null
        }
        renderItem={({ item, section }) => (
          <View style={{ marginBottom: 8 }}>
            {item.session ? (
              <SessionCard session={item.session} />
            ) : (
              <StatePanel
                loading={section.list.isPending}
                error={section.list.error}
                retry={() => void section.list.refetch()}
                empty="V této části zatím nejsou žádné relace."
              />
            )}
          </View>
        )}
      />
    </Page>
  );
}
