import { Pressable, View, type TextInput } from "react-native";
import { useRef, type ComponentProps } from "react";
import { Copy, Field } from "../../ui/components";

export function PromptField(props: ComponentProps<typeof Field>) {
  const input = useRef<TextInput>(null);
  return (
    <View>
      <Field
        {...props}
        ref={input}
        style={[props.style, { paddingRight: 48 }]}
      />
      {!!props.value && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Vymazat prompt"
          onPress={() => {
            props.onChangeText?.("");
            input.current?.focus();
          }}
          style={{
            position: "absolute",
            right: 0,
            top: 24,
            width: 44,
            height: 44,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Copy style={{ fontSize: 22 }}>×</Copy>
        </Pressable>
      )}
    </View>
  );
}
