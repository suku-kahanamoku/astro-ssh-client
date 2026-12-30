# Astro SSH Client

Webová konzole pro správu projektů, relací Codex CLI a interaktivních terminálů.
Backend používá přímo JSON-RPC protokol příkazu `codex app-server`. Verze CLI
je připnutá v `package-lock.json`. Terminál používá PTY z `command/exec`.

## Lokální spuštění

Vyžaduje Node.js 22.23.4+, npm, Git a Bash. Příkazy spouštěj v kořeni tohoto repozitáře.

```sh
npm ci
npm run setup -- "$HOME/Workspace" "$PWD/node_modules/.bin/codex"
npm run dev
```

Otevři http://localhost:4321/login. Přístupové údaje do lokálního formuláře
vzniknou při prvním spuštění v `~/.local/state/astro-ssh-client/workspace-access.txt`.
Pro běh sestavené aplikace použij `npm run build` a `npm start`.
Nastavení je v lokálním souboru `.env` s právy 600. V Gitu je jen `.env.example`.
`WORKSPACE_PATH` určuje kořen projektů. `CODEX_PATH` určuje spustitelný soubor.
Pro volitelný vzdálený vývoj přes SSH nastav `WORKSPACE_SSH_HOST` na svůj SSH alias
a obě cesty podle vzdáleného stroje. Host musí být předem ověřen v known_hosts.
V lokálním režimu se server spouští přes stdio. Pro samostatný místní web současně
s tunelem použij `HOST=::1` a adresu http://[::1]:4321.

## Práce s Codexem

Vyber projekt a napiš první prompt. Pod textovým polem můžeš zvolit model
a náročnost (Low, Medium, High nebo Extra). Nabídka závisí na modelu.
U existující relace formulář načte z Codexu naposledy uložený model a náročnost.
Volbu můžeš změnit pro další prompt.

Codex ukládá vlákna na stroji, kde běží CLI.
Web umí načíst historii, pokračovat v relaci, přerušit běžící tah, zobrazit změny
a žádosti o souhlas. Uzavření karty nezastaví serverovou práci.
Pro práci napříč projekty vyber **Contabo · celý workspace**. V sekci Projekty najdeš také **Terminál Contaba**. Výchozí adresář pro obě akce je kořen projektů.
Každá nová relace používá `workspace-write` a `on-request`. Rozšíření oprávnění
potvrzuje vlastník konzole. Terminál má oprávnění systémového uživatele a běží
nezávisle na dostupnosti ChatGPT.

Po výběru Google účtu na serveru tě konzole při chybějícím přihlášení Codexu
nasměruje na AI relace. Přes **Přihlásit přes ChatGPT** můžeš propojení kdykoli
obnovit. Kód zadej jen na oficiální stránce OpenAI, kterou otevře odkaz u kódu.
U osobního účtu povol v nastavení zabezpečení ChatGPT přihlášení kódem zařízení.
Codex ukládá přihlášení do svého vlastního adresáře na serveru a sám ho obnovuje.
Konzole používá `account/read`, `account/login/start` a `account/login/completed`.
Webovému klientu předává pouze jednorázový kód, oficiální adresu a stav autorizace.

## Instalace na Contabu

Proveď `git pull --ff-only`, `npm install`, `npm test` a `npm run build`.
Nastav `WORKSPACE_PATH=/home/workspace` a `CODEX_PATH=codex` v serverovém `.env`.
Systemd spouští samostatný Codex jako uživatele ubuntu. App-server komunikuje
přes privátní unixový socket pod `/run/codex-workspace`. Web nemá veřejné rozhraní
Codexu ani přímý přístup k jeho přihlášení. Na Ubuntu 24.04 se profil AppArmor
pro vytváření sandboxů přiděluje výhradně službě Codexu.

```sh
sudo install -m 0644 deploy/contabo/codex-workspace.apparmor /etc/apparmor.d/codex-workspace
sudo apparmor_parser -r /etc/apparmor.d/codex-workspace
sudo install -m 0644 deploy/contabo/codex-workspace.tmpfiles.conf /etc/tmpfiles.d/codex-workspace.conf
sudo systemd-tmpfiles --create /etc/tmpfiles.d/codex-workspace.conf
sudo install -m 0644 deploy/contabo/codex-workspace.service astro-ssh-client.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now codex-workspace
sudo systemctl restart astro-ssh-client
```

Archiv předchozích relací vytvoří správce jednorázově příkazem
`node scripts/archive-sessions.mjs CESTA_K_DB CESTA_K_HISTORY_JSON` s nastaveným
`WORKSPACE_PATH`. Uložení na serveru je v `/var/lib/astro-ssh-client/astro-ssh-client/history.json`,
vlastník služby a režim 600. Archiv obsahuje texty zpráv a metadata k projektům.
Původní relace jsou dostupné ke čtení, práci zahajuj v nové relaci Codexu.

## Webová konzole na Contabu

Otevři **[Astro SSH Client](https://sorry-jako.eu:10443/ai)** a vyber povolený účet
Google. Odkaz z `/dev/astro-ssh-client/` vede na stejnou konzoli.

Na Contabu Nginx pomocí `auth_request` kontroluje relaci Google před každým
požadavkem včetně API a statických souborů. Veřejné jsou pouze `GET /login`
a `POST /api/login`. Na serveru nastav `GOOGLE_OWNER_EMAIL` ve vlastním `.env`
a webové Client ID v `GOOGLE_CLIENT_ID` nebo použij již nastavené ID ve stavovém
adresáři. Přihlášení platí 12 hodin nebo do odhlášení. Prohlížeč používá
cookie `HttpOnly` a server uchovává relaci ve stavovém adresáři i po restartu.
Heslo z `workspace-access.txt` a Basic pro mobilní API fungují pouze v lokálním režimu.

V [Google Cloud](https://console.cloud.google.com/auth/clients) přidej do **Authorized
JavaScript origins** webového klienta `https://sorry-jako.eu:10443` (lokálně
`http://localhost:4321`). Nastav veřejné ID webového klienta v `GOOGLE_CLIENT_ID`
v `.env` nebo ho lokálně po přihlášení heslem ulož přes **Propojit Google**.
Pro přímé přihlášení nastav v `.env` také `GOOGLE_OWNER_EMAIL` na ověřenou
adresu svého účtu a restartuj klienta. Na `/login` pak stačí vybrat tento
účet. Lokálně může první účet propojit také uživatel přihlášený heslem
přes **Propojit Google**.
Soubor `google.json` vedle přístupu ke konzoli váže účet na trvalý identifikátor `sub`.

Veřejné podpisové klíče pro izolovanou službu stahuje systemd. Z adresáře
`deploy/contabo` nainstaluj jednotky a spusť časovač.

```sh
sudo install -m 0644 astro-ssh-google.service astro-ssh-google.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now astro-ssh-google.timer
sudo systemctl start astro-ssh-google.service
```

Brána používá samostatný HTTPS port kvůli oddělení od veřejných náhledů na téže
doméně. HTTPS certifikát čte z adresáře Let's Encrypt pro `sorry-jako.eu`.
Po aktualizaci čistého checkoutu přes Git a ověření aplikace spusť na Contabu:

```sh
cd /home/workspace/astro/astro-ssh-client/deploy/contabo
sudo docker compose config --quiet
sudo docker compose build https
sudo docker compose run --rm --no-deps https nginx -t
sudo docker compose up -d --force-recreate
sudo install -m 0755 reload-certificate.sh /etc/letsencrypt/renewal-hooks/deploy/astro-ssh-client
sudo install -m 0644 ssh-client.html /opt/workspace-gateway/paths/ssh-client.html
```

Brána předává požadavky pouze po přihlášení přes autorizovaný Google účet.
Webové rozhraní a lokální socket Codexu nejsou přístupné z veřejné sítě přímo.

## Struktura aplikace

Astro zpracovává stránky a HTTP rozhraní. Interaktivní části jsou React komponenty načítané podle otevřené stránky. Složka `src/modules` rozděluje odpovědnosti podle funkcí.

| Modul           | Odpovědnost                                             |
| --------------- | ------------------------------------------------------- |
| CoreModule      | Konfigurace, HTTP, validace, obnova dat přes SSE        |
| AuthModule      | Přihlášení do konzole, Google a relace prohlížeče       |
| CodexModule     | JSON-RPC, účet Codexu, katalog modelů a schvalování     |
| SessionModule   | Seznam relací, archiv, průběh požadavků a trvalá fronta |
| ChatModule      | Historie, editor, diktování a výsuvný panel nástrojů    |
| DashboardModule | Přehled práce a statistik                               |
| ProjectModule   | Vyhledání projektů, Git a odkazy na projekty            |
| TerminalModule  | Připojení k shellu, stream a xterm                      |
| UIModule        | Motiv, společné styly, potvrzování a oznámení           |

Sdílené typy v `shared/workspace.ts` používají web i Expo klient. Soubor musí zůstat nezávislý na DOM, Node.js a React Native. Přihlašovací údaje a práce se souborovým systémem patří do serverových modulů. Přístup k relaci ověřuje server i při načítání starších zpráv a detailů nástrojů.

Web načítá posledních 40 zpráv. Starší stránky načítá na vyžádání přes `before`. Živé aktualizace slučuje podle role a identifikátoru zprávy. Odeslání, Steer a fronta se po výpadku automaticky neopakují.

Po změně kontraktů spusť `npm test`, `npm run check`, `npm --prefix android test` a `npm --prefix android run check`. Mobilní závislosti nainstaluj pomocí `npm --prefix android ci`, které vygeneruje také HTML terminálu.

## Data, měření a testy

Web a Android používají stejné klíče dotazů, stránkování, pravidla pro prompty a slučování historie v `shared/`. TanStack Query sdílí načtená data, zápisy se automaticky neopakují. Seznam relací podporuje `limit`, `offset`, `status`, `project` a `search`. Bez parametrů vrací původní pole pro starší klienty. Statistiky a stránky používají stejný serverový index. Při prvním načtení index načte všechny stránky metadat z Codexu. Textové přírůstky se posílají přes SSE pouze po ověření konkrétní dvojice relace a projektu.

Přihlášený klient najde na `/api/workspace/metrics` počty požadavků, chyb, průměrné a nejdelší doby odezvy v milisekundách, počet otevřených proudů událostí a paměť procesu. Měření používá vzory cest bez parametrů a po restartu začíná znovu. U streamů se měří doba navázání spojení.

### Provoz úložiště

Server vyžaduje Node.js s podporou `node:sqlite`. První přístup v původním stavovém adresáři vytvoří `workspace.sqlite`. V jediné transakci importuje přihlášení z `browser-sessions.json`, archiv z `history.json` a frontu z `prompt-queue.json`. Původní JSON soubory zůstávají zálohou okamžiku přechodu. Další spuštění používají SQLite, včetně informace o dříve zahájených pokusech o doručení. Starý archiv připrav před prvním importem. Nativní historie Codexu zůstává u Codexu.

Provozuj jednu instanci webu. Terminály a živý stav relací jsou v paměti. Pro zálohu používej SQLite backup nebo při zastavené službě zachovej celý stavový adresář včetně případných souborů WAL. Při návratu ke staré verzi nejdřív zastav službu, zálohuj stav a spusť `node scripts/export-state.mjs CESTA_K_WORKSPACE_SQLITE NOVY_ADRESAR`. Vrať do stavového adresáře všechny tři aktuální soubory z exportu s oprávněním 600. Stará kopie fronty by mohla opakovat už doručené požadavky. Při opětovné migraci po provozu staré verze odlož před startem nového serveru původní databázi včetně WAL a SHM mimo stavový adresář, aby se importoval aktuální JSON.

### Automatické kontroly

`npm test` používá dočasný stavový adresář. Po sestavení spusť `npx playwright install chromium` a `npm run test:browser`. Test otevře izolovaný web na místním portu 14329 s testovacím procesem Codexu. Proměnná `TEST_BUILD` volí sestavený adresář, `CHROME_BIN` může určit existující prohlížeč. GitHub Actions kontrolují také typy, testy a export aplikace pro Android.

## Hlasové odpovědi v chatu

U odpovědi zvol **Přehrát**. Nabídka **Hlas** umožňuje změnit rychlost, vybrat český hlas a zapnout automatické čtení po dokončení nebo průběžně včetně pracovních komentářů. Výchozí režim je ruční. Web používá pouze místní systémové hlasy. Pokud český hlas v zařízení chybí, vyber **Jirka · AI na serveru**. Tento hlas běží na serveru aplikace a přijímá text odpovědi po krátkých úsecích. Souběžně může běžet jedna syntéza.

**Sluchátka vpravo u promptu** spustí samostatný hlasový rozhovor. Web posílá zvuk po pauze nebo po stisku **Domluveno** (nejvýše 24 sekund na repliku) k přepisu na serveru pomocí Whisperu. Android používá systémový přepis. Dočasný Codex dostane přepis, název relace, výběr z posledních deseti zpráv a až deset předchozích dvojic otázek a odpovědí z rozhovoru. Po přehrání odpovědi se mikrofon znovu zapne. Ukončením se zahodí historie rozhovoru. Rozhovor zachová rozepsaný prompt. Výslovný příkaz „Implementuj to“ vytvoří zadání z dohody a odešle ho agentovi nebo do fronty. Poté rozhovor skončí. Pro přepis s kontrolou před odesláním použij na webu mikrofon v textovém poli. Diktování závisí na podpoře prohlížeče a oprávnění mikrofonu. Rozpoznávání řeči a systémové hlasy na Androidu mohou používat síť. Čtení vynechává výstupy nástrojů a bloky kódu. Filtr nemůže zaručit skrytí všech citlivých údajů v běžném textu.

### Volitelný český model na novém serveru

Pro Linux s Pythonem 3.12 nainstaluj před spuštěním služby [Piper](https://pypi.org/project/piper-tts/) a [český model Jirka low](https://huggingface.co/rhasspy/piper-voices/tree/main/cs/cs_CZ/jirka/low) do neveřejného adresáře v kořeni projektu. Adresář `.voice` zůstává mimo Git a produkční build. Při aktualizaci webu jej zachovej. Instalace vyžaduje pip, curl a sha256sum.

```sh
mkdir -p .voice
/usr/bin/python3 -m pip install --only-binary=:all: --target .voice/runtime piper-tts==1.9.3 onnxruntime==1.32.0 numpy==2.6.0
base=https://huggingface.co/rhasspy/piper-voices/resolve/main/cs/cs_CZ/jirka/low/cs_CZ-jirka-low.onnx
curl -fsSL "$base" -o .voice/voice.onnx
curl -fsSL "$base.json" -o .voice/voice.onnx.json
/usr/bin/python3 -m pip install --only-binary=:all: --target .voice/whisper --no-deps pywhispercpp==1.5.3
curl -fsSL https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin -o .voice/base.bin
sha256sum -c <<'CHECKSUM'
422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898  .voice/base.bin
72e73fb306a165b41927d2c9d882f71e9f1c86ac5edf37c5441370a6e4e6ef7d  .voice/voice.onnx
fc32d8cdd23a6461fdd355de422daad6271cbf15033b754343b8a9262cca1f76  .voice/voice.onnx.json
CHECKSUM
```

V hlasovém rozhovoru jsou ve výchozím nastavení zapnuté stručné odpovědi. Delší text převypráví Codex v samostatné dočasné relaci bez nástrojů. Jde o další požadavek na model. Zprávy do 110 znaků po filtraci se přečtou přímo. Pro ruční shrnutí zvol **Přehrát stručně**, pro automatické **Hlas → Stručně po dokončení**. Tlačítko **Přehrát** zachová původní čtení. Důležité údaje si ověř v úplném textu, protože shrnutí může něco vynechat.
