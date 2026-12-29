# SpkForge — progetto

[English](../en/design.md) | Italiano

Stato: bozza, 15/11/2026.

## 1. Perché esiste

La sorgente di pacchetti comunitaria più nota per Synology DSM 7, *我不是矿神* (spk7.imnks.com),
ha chiuso il 1° novembre 2026. Il suo software server, `tbc0309/sspks-imnks`, resta su GitHub
sotto GPL-3.0. Le conseguenze che ci toccano direttamente sono due:

1. **Non esiste più uno ZeroTier nativo per DSM 7.** ZeroTier pubblica per DSM 7 solo una ricetta
   Docker (`pkg/synology/dsm7-docker`) e SynoCommunity ZeroTier non lo distribuisce affatto.
2. **I suoi pacchetti muoiono quando scade una chiave di firma.** Il 15/11/2026 un NAS con DSM
   7.2.2 si è riavviato e non è riuscito ad avviare il pacchetto ZeroTier 1.14.2: `verify signature
   failed: openpgp: key expired`, poi `real-start-stop-status signature is not match`. Ogni NAS con
   lo ZeroTier di quella sorgente (1.14.2 o 1.16.2) lo perde al primo riavvio del pacchetto o del
   NAS. Dove sta davvero quella firma è spiegato al punto 2.1.

Costruiamo una sorgente di pacchetti nostra, scritta da zero e di proprietà di MTSistemi. È
pubblicata in forma pubblica su GitHub, ha un'interfaccia web di primo livello e il suo primo
pacchetto è ZeroTier all'ultima release upstream (1.16.2 nel momento in cui scriviamo).

Il dominio originale resta registrato fino al 16/11/2029, poi viene rilasciato. Ogni NAS che ha
ancora spk7.imnks.com fra le sorgenti va ripulito prima di allora: chi registrerà il dominio dopo
potrebbe distribuirgli pacchetti.

## 2. Cosa vuol dire "firmato MTSistemi" su DSM 7

La DSM 7 Developer Guide di Synology elenca fra le modifiche del Centro pacchetti "Remove keyring"
e "Remove trust level": il meccanismo di firma degli SPK è deprecato. Un pacchetto di terze parti
si installa dopo l'avviso "non verificato da Synology", firmato o no.

### 2.1 Il guasto del 15/11/2026 non era la firma di DSM

L'ispezione di due NAS colpiti (in sola lettura, 15/11/2026) ha mostrato che la firma scaduta è di
**SimplePermissionManager** (SPM, maintainer "Jim Ma"), un pacchetto di supporto su cui lo ZeroTier
di imnks si appoggiava per girare da root:

- il `conf/privilege` del pacchetto dice `"run-as": "package"`, come DSM 7 richiede;
- il suo `scripts/start-stop-status` passa la mano a `/usr/local/bin/spm-exec`, un eseguibile
  setuid root installato da SPM, che controlla `real-start-stop-status.sig` (un JSON con lo SHA-256
  dello script e una firma OpenPGP) e poi esegue `real-start-stop-status` da root;
- la firma è stata fatta il 07/09/2026 con la chiave RSA
  `E38C0638527CF10A5FFB62D9677D7DC366037538`, di cui spm-exec si fida e che nel frattempo è
  scaduta, quindi spm-exec rifiuta ogni avvio.

Il modo di guasto è quindi "un intermediario di privilegi di terze parti con una chiave a
scadenza", non la firma di DSM.

Decisione:

- **Nessuna dipendenza da altri pacchetti** (Mattia, 15/11/2026): né SPM, né altri intermediari
  di privilegi, nessun `install_dep_packages`. Solo ciò che DSM fornisce più i nostri eseguibili.
- **Nessuna dipendenza da SPM o da altri intermediari di privilegi.** Il nostro ZeroTier
  ottiene i diritti che gli servono (`/dev/net/tun`, configurazione di rete) dall'attività
  all'avvio descritta in 3.3, che non ha scadenza.
- **I pacchetti arrivano a DSM senza `syno_signature.asc`.** DSM 7 non le dà alcuna fiducia, e
  l'indicizzatore rifiuta qualunque SPK che ne contenga una, così un pacchetto upstream rifirmato
  non può passare.
- **La firma MTSistemi sta nella filiera**, dove chiunque la può verificare:
  - ogni SPK che costruiamo riceve un'**attestazione di provenienza** GitHub (Sigstore, senza
    chiave, legata al repository e al workflow MTSistemi);
  - ogni release porta un manifest `SHA256SUMS`. È prevista una firma separata fatta con una
    chiave di rilascio MTSistemi: la chiave non esiste ancora (sezione 6);
  - quando si importa una release, il server pubblica un file solo se il suo SHA-256 è in
    `SHA256SUMS` e GitHub ha un'attestazione per quel digest dal repository configurato. Si fida
    della risposta di GitHub via TLS e non verifica da sé la firma Sigstore;
  - la pagina del pacchetto mostra se un file ha un'attestazione registrata, con il comando che
    verifica la firma. Un file caricato a mano non ce l'ha.
- L'integrità lato NAS viene da ciò che DSM controlla davvero: `md5` e `size` del catalogo devono
  corrispondere al file scaricato.

## 3. Componenti

```
spkforge/
├─ packages/spk/      Libreria SPK: legge INFO, icone ed elenco file da un .spk (tar), checksum
├─ packages/server/   Server HTTP: endpoint catalogo DSM, API pubblica, API admin, indicizzatore
├─ packages/web/      Interfaccia web (React, bilingue en/it)
├─ recipes/zt-syno-net/  Il pacchetto ZeroTier (zt-syno-net): build, struttura, script
├─ docs/en, docs/it   Documentazione, inglese e italiano
└─ .github/workflows  CI, build dei pacchetti, release, attestazioni
```

Linguaggio e runtime: TypeScript su Node.js 24 per server e interfaccia, una sola toolchain.
SQLite tramite il `node:sqlite` integrato, quindi nessun modulo nativo da compilare. Il server si
distribuisce come immagine container e come normale applicazione Node.

### 3.1 Endpoint catalogo DSM

Il Centro pacchetti chiama l'URL della sorgente in GET o POST con questi campi (osservati su DSM
7.2):

| Campo | Esempio | Uso |
|---|---|---|
| `arch` | `geminilake` | piattaforma; ricondotta alla famiglia (x86_64, armv8, armv7) |
| `unique` | `synology_geminilake_723p` | indizio sul modello, usato anche per le statistiche |
| `major`, `minor`, `micro` | `7`, `2`, `2` | versione DSM |
| `build`, `nano` | `72806`, `10` | build e update DSM |
| `language` | `ita`, `enu` | `dname`, `desc`, `changelog` localizzati |
| `package_update_channel` | `stable`, `beta` | i pacchetti beta solo su `beta` |
| `timezone` | `Rome` | ignorato |

La risposta è `{"packages": [...]}`, una voce per pacchetto: la versione più recente adatta alla
piattaforma e alla build DSM. Campi della voce: `package`, `version`, `dname`, `desc`,
`changelog`, `link`, `md5`, `size`, `thumbnail`, `thumbnail_retina`, `snapshot`, `qinst`,
`qstart`, `qupgrade`, `deppkgs`, `conflictpkgs`, `startable`, `maintainer`, `maintainer_url`,
`distributor`, `distributor_url`, `download_count`, `recent_download_count`, `beta`.

Regole di scelta:

1. l'`arch` nell'INFO del pacchetto contiene la piattaforma, la sua famiglia oppure `noarch`;
   `armv7` da solo vale solo per `alpine` e `alpine4k`, come su DSM: le altre piattaforme ARM a 32
   bit vanno nominate;
2. `os_min_ver` ≤ versione DSM del NAS e, se presente, `os_max_ver` ≥ quella versione;
3. versioni beta solo quando il canale è `beta`;
4. fra quelle rimaste vince la versione più alta (ordinamento Synology: `1.16.2-3` > `1.16.2-2`);
5. a parità di versione, il file per la CPU del NAS vince su quello `noarch`.

### 3.2 Interfaccia web

Bilingue (inglese e italiano), segue il browser e ha un selettore. Tema chiaro e scuro.
Lato pubblico:

- catalogo con ricerca, filtro per modello o architettura, versione DSM e canale;
- pagina del pacchetto: descrizione, changelog, versioni per architettura, download, checksum,
  stato di provenienza e firma, e i comandi da copiare per verificarli;
- "Aggiungi questa sorgente al tuo NAS": l'URL più i passi nel Centro pacchetti, per versione DSM;
- un aiuto "quale pacchetto va sul mio NAS": si sceglie il modello e si vede cosa si installa.

Lato amministrazione (dietro login):

- caricare uno SPK, o importarlo da una release GitHub;
- pacchetti rifiutati e perché;
- promuovere una versione da beta a stabile, ritirare un file e ripristinarlo;
- statistiche di download per pacchetto, versione, architettura e build DSM.

### 3.3 Pacchetto ZeroTier: zt-syno-net

- Sorgente: il tag upstream di ZeroTierOne, solo client (codice MPL-2.0; `nonfree/` non si
  compila).
- Nome del pacchetto `zt-syno-net` (guida: [zt-syno-net.md](zt-syno-net.md)).
- Binari statici per ogni famiglia di CPU con DSM 7: x86_64 (Intel e AMD), armv8, armv7, i686;
  più un pacchetto universale noarch con tutti e quattro, che sceglie quello giusto all'avvio e
  si installa su qualunque modello, anche su piattaforme che mancano dal nostro elenco.
- Uno SPK per famiglia più quello universale, versione `<upstream>-<build>`, per esempio
  `1.16.2-1`.
- Gira come utente del pacchetto con `CAP_NET_ADMIN`. La procedura di installazione crea, con la
  password dell'amministratore, una sola attività all'avvio eseguita da root, che contiene il testo
  di un piccolo guardiano: carica `tun`, concede la capability dopo ogni installazione o
  aggiornamento, prende l'identità di un pacchetto ZeroTier precedente (così il node ID non cambia)
  e avvia il pacchetto quando DSM lo vuole acceso. Root non scrive mai nelle cartelle del
  pacchetto: lo fa l'utente del pacchetto.
- Costruiti e attestati in GitHub Actions. Un workflow pianificato controlla se esce un nuovo tag
  upstream; il rilascio resta un passo deliberato.

Risolti su NAS veri a novembre 2026 (dettagli in [zt-syno-net.md](zt-syno-net.md)):

- root e `/dev/net/tun` senza intermediari di privilegi: l'attività all'avvio descritta sopra. DSM
  rifiuta script privilegiati e capability sui file dentro i pacchetti di terze parti;
- passaggio dal vecchio pacchetto `zerotier`: nome di pacchetto diverso, e il guardiano copia
  identità e reti da `/var/packages/zerotier/var` o da `/volume1/@appdata/zerotier`.

### 3.4 Pubblicazione nella community

Il pacchetto ZeroTier deve arrivare a tutti anche dalle sorgenti della community, non solo da
SpkForge: la ricetta si contribuisce a SynoCommunity (`SynoCommunity/spksrc`, una ricetta `cross/`
e una `spk/`), che la costruisce e la distribuisce. Quel contributo segue la licenza di spksrc
(BSD-3-Clause), come spksrc richiede.

Lì il pacchetto si chiama `zerotier-one`, non `zt-syno-net`: con lo stesso nome il Centro pacchetti
proporrebbe la build di SynoCommunity come aggiornamento di quella di SpkForge (e viceversa), con
utenti del pacchetto diversi. Ciascuna build prende l'identità dell'altra, così un NAS può passare
dall'una all'altra.

## 4. Regole del repository

- Codice, identificatori, nomi dei file, commenti, messaggi di commit: inglese.
- Testi per l'utente (interfaccia, documentazione): inglese e italiano, allineati.
- Repository pubblico sull'account GitHub `MTSistemi`; commit con autore `info@mtsistemi.it`.

## 5. Decisioni prese

- Nome: **SpkForge**. Licenza: **AGPL-3.0-or-later**, copyright MTSistemi. I contributi si
  accettano con un accordo di licenza (CLA), così MTSistemi può offrire anche altre licenze.
- Repository: pubblico, solo `github.com/MTSistemi/SpkForge`.
- Istanza pubblica: https://spkforge.mtsistemi.it (container di MTSistemi).

## 6. Decisioni aperte

- Chiave di rilascio MTSistemi: crearla è un passo deliberato, da fare con Mattia. Fino ad allora
  una release porta l'attestazione GitHub e `SHA256SUMS`, senza una firma nostra.
