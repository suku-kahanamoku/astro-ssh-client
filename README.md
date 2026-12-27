# Astro SSH Client

Vývojová konzole pro Contabo Workspace.

## Spuštění na Contabu

Na Contabu běží sestavená aplikace v `/home/workspace/astro/astro-ssh-client` jako služba
`astro-ssh-client.service`. V režimu `WORKSPACE_ON_SERVER=1` čte projekty
z `/home/workspace` a používá OpenCode na `127.0.0.1:4096` přímo. Služba
přebírá přístupové údaje OpenCode ze serverového souboru `/etc/opencode-workspace.env`.
Samostatné přihlášení do webu je v privátním adresáři služby.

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
sudo systemctl daemon-reload
sudo systemctl restart astro-ssh-client.service
sudo systemctl is-active astro-ssh-client.service
```

Na počítači s přístupem přes SSH si zobraz údaje pro přihlášení a otevři tunel.

```sh
ssh contabo 'cat /var/lib/astro-ssh-client/astro-ssh-client/workspace-access.txt'
ssh -NT -o ExitOnForwardFailure=yes -L 127.0.0.1:4321:127.0.0.21:4321 contabo
```

Otevři **http://127.0.0.1:4321**. Ctrl+C ukončí tunel. Aplikace dál běží na serveru.

## Lokální vývoj

```sh
npm ci
npm run dev
```

Otevři **http://127.0.0.1:4321**. Astro používá pevný port `4321` a ukončí start při konfliktu. Aplikace předpokládá funkční SSH alias `contabo` s ověřeným host klíčem a přístupem ke konfiguraci služby OpenCode. Volitelně můžeš přepsat alias přes `WORKSPACE_SSH_HOST`. SSH tunel i serverové přihlášení k OpenCode spravuje sama aplikace; prohlížeč se připojuje pouze k místnímu Astro.

Při prvním otevření stránky vznikne soubor `~/.local/state/astro-ssh-client/workspace-access.txt` s místním přihlášením do webu. Při nastaveném `XDG_STATE_HOME` najdeš soubor ve stejné podsložce tohoto adresáře. Přístupové údaje jsou mimo zdrojový projekt a soubor je přístupný jen vlastníkovi.

- **Dashboard** zobrazuje běžící a neaktivní relace na Contabu. Neaktivní relaci lze znovu otevřít a pokračovat.
- **AI relace**: tabulka, založení nové relace s výběrem Git projektu a prvním promptem, detail s historií, nástroji, průběhem a případným schvalováním. Odeslání promptu běží dál na Contabu i po zavření stránky.
- **Projekty**: automaticky zjištěné Git checkouty pod `/home/workspace`; detail může otevřít vlastní interaktivní Bash přes OpenCode PTY, podporuje vstup, změnu velikosti a Ctrl+C. Odchod ze stránky shell neukončuje; k tomu slouží tlačítko **Ukončit shell**.

Relace vznikají v původním OpenCode a můžeš na ně navázat i terminálovým klientem. Přístup k shellu je v této verzi vázán na místní aplikaci (`127.0.0.1`); směrování veřejné adresy není součástí tohoto projektu.

```sh
npm test
npm run build
```
