import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Modal, View } from "react-native";
import { router } from "expo-router";
import { useClient } from "../../core/connection";
import { keys } from "../../core/queries";
import { Action, Field, Surface, styles, Notice } from "../../ui/components";

export function SessionControls({
  id,
  project,
  title,
  detail = false,
}: {
  id: string;
  project: string;
  title: string;
  detail?: boolean;
}) {
  const client = useClient(),
    cache = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const display = title || "Relace bez názvu";
  const save = useMutation({
    mutationFn: (action: "rename" | "delete") =>
      action === "rename"
        ? client.renameSession(id, project, name.trim())
        : client.deleteSession(id, project),
    onSuccess: (_, action) => {
      setEditing(false);
      void cache.invalidateQueries({ queryKey: keys.sessions });
      void cache.invalidateQueries({ queryKey: keys.stats });
      if (action === "rename")
        void cache.invalidateQueries({ queryKey: keys.detail(id, project) });
      else if (detail) router.replace("/ai");
    },
    onError: (e, action) => {
      if (action === "delete")
        Alert.alert("Relaci se nepodařilo smazat", e.message);
    },
  });
  const confirm = () =>
    Alert.alert(
      "Smazat relaci „" + display + "“?",
      (id.startsWith("ses_") ? "" : "Smažou se i podřízené relace. ") +
        "Smazání je nevratné.",
      [
        { text: "Zrušit", style: "cancel" },
        {
          text: "Smazat",
          style: "destructive",
          onPress: () => save.mutate("delete"),
        },
      ],
    );
  const menu = () =>
    Alert.alert(display, undefined, [
      { text: "Zrušit", style: "cancel" },
      {
        text: "Přejmenovat",
        onPress: () => {
          save.reset();
          setName(title);
          setEditing(true);
        },
      },
      { text: "Smazat", style: "destructive", onPress: confirm },
    ]);
  return (
    <>
      <Action
        secondary
        label={detail ? "Možnosti relace" : "•••"}
        accessibilityLabel={"Možnosti relace " + display}
        onPress={menu}
        busy={save.isPending}
      />
      {editing && (
        <Modal
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (!save.isPending) setEditing(false);
          }}
        >
          <View
            style={{
              flex: 1,
              padding: 16,
              justifyContent: "center",
              backgroundColor: "#0008",
            }}
          >
            <Surface>
              <Field
                label="Název relace"
                autoFocus
                selectTextOnFocus
                value={name}
                onChangeText={setName}
                maxLength={200}
                editable={!save.isPending}
              />
              {save.error && <Notice error>{save.error.message}</Notice>}
              <View style={styles.row}>
                <Action
                  secondary
                  label="Zrušit"
                  disabled={save.isPending}
                  onPress={() => setEditing(false)}
                />
                <Action
                  label="Uložit"
                  busy={save.isPending}
                  disabled={!name.trim() || name.trim() === title}
                  onPress={() => save.mutate("rename")}
                />
              </View>
            </Surface>
          </View>
        </Modal>
      )}
    </>
  );
}
