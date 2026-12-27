# Astro SSH Client

Vývojová konzole pro Git projekty, AI relace a interaktivní terminál přes OpenCode.

## První spuštění na vlastním počítači

Potřebuješ Linux, Node.js 22.12+ a nainstalovaný OpenCode s přihlášením k vybranému
poskytovateli modelu. Použij stejného uživatele jako v terminálu s OpenCode.

```sh
npm ci
npm run setup -- "/cesta/k/projektům" "/cesta/k/opencode"
npm run dev
```

Otevři **http://127.0.0.1:4321**. Při prvním požadavku na OpenCode klient spustí
`opencode serve` na loopbacku s privátním heslem platným po dobu běhu procesu.
SSH je volitelné. Pro použití sestavené aplikace spusť `npm run build` a `npm start`.

Při prvním otevření stránky vznikne soubor `~/.local/state/astro-ssh-client/workspace-access.txt` s místním přihlášením do webu. Při nastaveném `XDG_STATE_HOME` najdeš soubor ve stejné podsložce tohoto adresáře. Přístupové údaje jsou mimo zdrojový projekt a soubor je přístupný jen vlastníkovi.

## Nastavení v `.env`

Příkaz `npm run setup` vytvoří soubor `.env` s oprávněním 600. Existující soubor
zachová. Pokud je OpenCode v PATH a projekty v `~/Workspace`, můžeš argumenty
vynechat. Cesty lze upravit také ručně podle [.env.example](.env.example).

```dotenv
OPENCODE_PATH="/absolutní/cesta/k/opencode"
WORKSPACE_PATH="/absolutní/cesta/k/projektům"
```

- `OPENCODE_PATH` je spustitelný soubor OpenCode. Cestu zjistíš přes `command -v opencode`.
- `WORKSPACE_PATH` je kořen se složkami Git projektů. Klient hledá repozitáře až čtyři úrovně pod ním a zobrazuje historii jen z tohoto workspace. V lokálním režimu funguje i `~/`.
- `HOST=::1` umožní otevřít **http://[::1]:4321** současně s SSH tunelem na `127.0.0.1:4321`. Port je pevný. Aplikaci po změně `.env` znovu spusť. Astro na pozadí ukončíš příkazem `npm run dev -- stop`.
- Pro vzdálený režim nastav `WORKSPACE_SSH_HOST` na svůj SSH alias a `WORKSPACE_PATH` na absolutní cestu na vzdáleném serveru. SSH vyžaduje ověřený host klíč a přístup ke službě OpenCode na vzdáleném portu 4096 s údaji v `/etc/opencode-workspace.env`. Spustitelný soubor v tomto režimu vybírá služba na vzdáleném počítači.

Každý stroj používá vlastní `.env`. Do Gitu patří jen `.env.example`.

## Práce s projekty

- **Dashboard** zobrazuje běžící a neaktivní relace v nastaveném workspace. Neaktivní relaci lze znovu otevřít a pokračovat.
- **AI relace**: tabulka, založení nové relace s výběrem Git projektu a prvním promptem, detail s historií, nástroji, průběhem a případným schvalováním. Odeslání promptu běží dál i po zavření stránky, dokud běží OpenCode.
- **Projekty**: automaticky zjištěné Git checkouty pod `WORKSPACE_PATH`; detail může otevřít vlastní interaktivní Bash přes OpenCode PTY, podporuje vstup, změnu velikosti a Ctrl+C. Odchod ze stránky shell neukončuje; k tomu slouží tlačítko **Ukončit shell**.

Relace vznikají v původním OpenCode a můžeš na ně navázat i terminálovým klientem. Web i OpenCode poslouchají na loopbacku. Na Contabu zajišťuje HTTPS přístup k webu samostatná reverzní proxy.

```sh
npm test
npm run build
```

## Contabo a sdílený OpenCode

Na Contabu běží sestavená aplikace v `/home/workspace/astro/astro-ssh-client` jako služba
`astro-ssh-client.service`. V režimu `WORKSPACE_ON_SERVER=1` čte projekty
z `/home/workspace` a používá OpenCode na `127.0.0.1:4096` přímo. Služba
přebírá přístupové údaje OpenCode ze serverového souboru `/etc/opencode-workspace.env`.
Samostatné přihlášení do webu je v privátním adresáři služby.

Při prvním nasazení vytvoř `.env` přímo v checkoutu na serveru jako uživatel
`ubuntu` příkazem `npm run setup -- /home/workspace /usr/local/bin/opencode`.
Služba webu i služba OpenCode čtou stejný soubor. Proměnnou `WORKSPACE_ON_SERVER=1`
nastavuje systemd, aby klient používal již běžící OpenCode na portu 4096.
Pro službu `opencode-workspace` nainstaluj také drop-in
`opencode-workspace.service.d/paths.conf` do `/etc/systemd/system/opencode-workspace.service.d/`.
Po změně cest restartuj nejprve `opencode-workspace` a pak `astro-ssh-client`.

Změny nejdřív commitni a pushni na GitHub. Na Contabu aktualizuj čistý checkout
větve `main` jako uživatel `ubuntu`. Po úspěšném sestavení restartuj službu.

```sh
set -e
cd /home/workspace/astro/astro-ssh-client
test "$(git branch --show-current)" = main
test -z "$(git status --porcelain)"
git pull --ff-only
npm ci
npm test
npm run build
sudo install -m 0644 astro-ssh-client.service /etc/systemd/system/
sudo install -D -m 0644 opencode-workspace.service.d/paths.conf /etc/systemd/system/opencode-workspace.service.d/paths.conf
sudo systemctl daemon-reload
sudo systemctl restart astro-ssh-client.service
sudo systemctl is-active astro-ssh-client.service
```

## Webová konzole na Contabu

Otevři **[Astro SSH Client](https://sorry-jako.eu:10443/ai)** a vyber povolený účet
Google. Odkaz z `/dev/astro-ssh-client/` vede na stejnou konzoli.

Na Contabu Nginx pomocí `auth_request` kontroluje relaci Google před každým
požadavkem včetně API a statických souborů. Veřejné jsou pouze `GET /login`
a `POST /api/login`. Na serveru nastav `GOOGLE_OWNER_EMAIL` ve vlastním `.env`
a webové Client ID v `GOOGLE_CLIENT_ID` nebo použij již nastavené ID ve stavovém
adresáři. Relace trvá 12 hodin a zaniká při odhlášení nebo restartu klienta.
Heslo z `workspace-access.txt` a Basic pro mobilní API fungují pouze v lokálním režimu.

V [Google Cloud](https://console.cloud.google.com/auth/clients) přidej do **Authorized
JavaScript origins** webového klienta `https://sorry-jako.eu:10443` (lokálně
`http://localhost:4321`). Nastav veřejné ID webového klienta v `GOOGLE_CLIENT_ID`
v `.env` nebo ho lokálně po přihlášení heslem ulož přes **Propojit Google**.
Pro přímé přihlášení nastav v `.env` také `GOOGLE_OWNER_EMAIL` na ověřenou
adresu svého účtu a restartuj klienta. Na `/login` pak stačí vybrat tento
účet. Lokálně může první účet propojit také uživatel přihlášený heslem
přes **Propojit Google**.
Soubor `google.json` vedle `workspace-access.txt` váže konzoli na jediný účet
pomocí Google `sub`. Další přihlášení přes Google otevře AI relace a při chybějícím
nebo prošlém přihlášení OpenCode nabídne kód k autorizaci ChatGPT.

Veřejné podpisové klíče pro izolovanou službu stahuje systemd. Z adresáře
`deploy/contabo` nainstaluj jednotky a spusť časovač.

```sh
sudo install -m 0644 astro-ssh-google.service astro-ssh-google.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now astro-ssh-google.timer
sudo systemctl start astro-ssh-google.service
```

### Přihlášení OpenCode k ChatGPT

Když Contabu chybí platné přihlášení k ChatGPT, stránka **AI relace** i detail chatu
automaticky zobrazí kód. Při obnovení stránky se obnoví stejná čekající autorizace.
Přihlášení lze spustit i tlačítkem **Přihlásit přes ChatGPT** nebo přímo u zprávy s chybou 401.
Zobrazený kód zadej na stránce OpenAI, kterou otevře odkaz vedle kódu. Potvrď
přihlášení a vrať se do konzole. Kód nikomu neposílej. Po úspěšném přihlášení
zopakuj poslední neúspěšný prompt. OpenCode uloží vlastní přihlášení pod účtem
služby na Contabu a obnovuje ho i po odpojení PC. Při zrušení oprávnění nebo
odmítnutí obnovy účtem OpenAI je nutné autorizaci zopakovat. Přihlášení
nemigruje historii relací mezi počítači.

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

Nginx na portu 10443 přijímá jen požadavky na nakonfigurovanou doménu. Před
předáním na lokální server ověřuje původ požadavku. Provoz OpenCode na portu
4096 zůstává interní. Stávající SSH tunel lze používat i nadále.

```sh
ssh -NT -o ExitOnForwardFailure=yes -L 127.0.0.1:4321:127.0.0.21:4321 contabo
```

Otevři **http://127.0.0.1:4321**. Ctrl+C ukončí tunel. Aplikace dál běží na serveru.
