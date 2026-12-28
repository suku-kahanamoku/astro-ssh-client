# Ochrana náhledů na Contabu

Skripty patří k nasazení SSH Clientu. Mění jen provozní nastavení. Nasazuj přes Git po kontrole původu, větve, čistého checkoutu a SHA. Spouštěj z adresáře deploy/contabo/guard jako správce.

## Náhledy

`preview install workspace-astro@astro-scaffold` vytvoří systémový účet bez přihlašování a doplní příslušnou systemd jednotku. Před prvním startem nainstaluj skript preview do /usr/local/lib/workspace-guard/ a jednotku workspace-prepare@.service do /etc/systemd/system/. Po instalaci restartuj jen daný náhled a ověř HTTP odpověď. Při problémech příkaz `preview undo workspace-astro@astro-scaffold` obnoví původní běh se sdíleným účtem, tím se oslabí izolace.

Samostatná služba připravuje kopii ze serverového checkoutu. Při startu porovnává commit a změny balíčků nebo sestavení. Po změně zdrojů mimo Git, novém buildu ze stejného commitu nebo změně oprávnění lze během běhu přichystat novou kopii příkazem `preview stage workspace-astro@astro-df-admin` a pak provést `systemctl restart workspace-astro@astro-df-admin`. Pro DiamondFish používej jednotku workspace-diamondfish. Do kopií neukládej provozní data, která mají přežít nové nasazení.

Veřejně čitelný adresář src se připojuje z pracovní kopie jen pro čtení. Pokud obsahuje omezené soubory, použije se jeho izolovaná kopie. Po změně oprávnění zdrojů spusť znovu install. Původní práva souborů zůstanou beze změny.

## Brána a PHP

Po změně původních pravidel brány v /opt/workspace-gateway spusť `./gateway check` a následně `./gateway apply`. Příkaz odvodí konfiguraci z aktuálních pravidel. Adminer používá stejné údaje jako rozhraní na portu 8443 a Mailpit jako rozhraní na portu 9443. Vždy načítej také compose.override.yaml, což je výchozí chování docker compose bez přepínače -f.

`./php` ponechá datové svazky zapisovatelné a připojí zdrojové soubory jen pro čtení. Do příštího vytvoření kontejneru se může původní režim v docker inspect lišit od skutečného připojení. Kontroluj mountinfo běžícího procesu. Po restartu Dockeru ochranu obnovuje workspace-php-mount.service.

## Kontroly

Pravidla firewallu platí pro eth0. Před změnou ověř rozhraní, porty, syntaxi přes nft -c a zajisti nezávislou možnost návratu. Nespouštěj flush ruleset. Ověř nové SSH spojení a dostupnost veřejných služeb před potvrzením změn.

Kontrolu lze kdykoli spustit příkazem `systemctl start workspace-verify.service`. Výsledky vypíše `journalctl -u workspace-verify.service`. Časovač běží každých deset minut. Kontrola při zjištění zapisovatelného PHP checkoutu znovu připojí svazek jen pro čtení. Externí notifikace nejsou zapnuté.
