# Contabo Workspace pro Android

Mobilní klient pro stejné Workspace API jako `astro-ssh-client`. Expo Router skládá navigaci, `src/features/` obsahuje samostatné obrazovky a `src/core/` vlastní připojení, datové kontrakty a živé události. Aplikace ukládá přihlašovací údaje přes Android SecureStore. Interaktivní terminál renderuje ANSI výstup pomocí lokálně zabaleného xterm, bez načítání HTML ze serveru.

## Připojení k místnímu Workspace

1. Spusť webový `astro-ssh-client` z nadřazené složky na `127.0.0.1:4321`.
2. Připoj telefon přes USB s aktivním laděním (nebo použij emulátor) a spusť `adb reverse tcp:4321 tcp:4321`.
3. V aplikaci zadej `http://127.0.0.1:4321` a přihlašovací údaje z webového Workspace. Aplikace používá stejné relace a Git projekty na Contabu jako web. Po zadání promptu můžeš aplikaci zavřít: OpenCode pokračuje na Contabu.

USB build povoluje HTTP výhradně na této loopback adrese. Běžný build přijímá důvěryhodný HTTPS origin hostující toto Workspace API. Adresa OpenCode ani stávající brána pro Astro náhledy toto API nenahrazují.

## Vývoj a APK

```sh
npm ci
npm test
npm run check
npm run android
```

`npm run android` připraví nativní projekt a spustí appku na připojeném zařízení. Instalovatelný USB APK s přibaleným JavaScriptem sestaví `npm run apk:usb` do `android/app/build/outputs/apk/release/app-release.apk`. Sestavení používá Android SDK a JDK 17. Vygenerovaný nativní projekt, APK i balíček xterm jsou výstupy sestavení.
