# Dokončení změn v projektu

- Zachovej produkční provoz přes `dist/server/entry.mjs`. Nepřepínej službu na `npm run dev`.
- Po jakékoli změně v tomto projektu vždy na závěr spusť `npm run build` a ověř, že skončil úspěšně. Po další úpravě build zopakuj.
- Pokud služba `astro-ssh-client` používá `dist/server/entry.mjs`, sestav aplikaci do samostatného adresáře pomocí `npm run build -- --outDir <adresář>`. Zachovej soubory běžící verze až do úspěšného dokončení buildu.
- Po úspěchu přenes nový výstup do `dist` bez smazání starších verzovaných souborů. Pokud se nasazený výstup změnil, restartuj pouze `astro-ssh-client` a ověř dostupnost webu. Zachovej stavový adresář služby, aby po restartu zůstala platná přihlášení.
- Při selhání buildu ponech běžící verzi beze změny. V závěrečné odpovědi uveď výsledek buildu a nasazení.
