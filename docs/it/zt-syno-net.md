# zt-syno-net — ZeroTier per Synology DSM 7

[English](../en/zt-syno-net.md) | Italiano

zt-syno-net è ZeroTier One, compilato senza modifiche dai sorgenti upstream, impacchettato per ogni
NAS Synology con DSM 7: Intel e AMD (x86_64), ARM a 64 bit (armv8), ARM a 32 bit (armv7) e Intel
Atom a 32 bit (i686).

Gira **senza root**, **non dipende da altri pacchetti** e **si riavvia da solo** se si ferma: non
usa SimplePermissionManager né altri intermediari di privilegi, né firme con una scadenza.

## Quale file

| File | Per |
|---|---|
| `zt-syno-net_universal_<versione>.spk` | qualunque modello con DSM 7; sceglie la build giusta all'avvio. Nel dubbio, questo. |
| `zt-syno-net_x86_64_<versione>.spk` | modelli Intel e AMD |
| `zt-syno-net_armv8_<versione>.spk` | modelli ARM a 64 bit (Realtek RTD1296/RTD1619B, Marvell Armada 37xx) |
| `zt-syno-net_armv7_<versione>.spk` | modelli ARM a 32 bit (Armada 370, 375, 38x e XP, Alpine, Comcerto 2000, Monaco) |
| `zt-syno-net_i686_<versione>.spk` | modelli Intel Atom a 32 bit (evansport) |

DSM accetta un file in base alla piattaforma del NAS, non a ciò che stampa `uname -m`. La pagina
iniziale di https://spkforge.mtsistemi.it trova il file giusto partendo dal modello. Fino alla
1.16.2-18 il file armv7 non nominava Armada 370, 375, XP e Comcerto 2000: DSM lo rifiutava, per
esempio, su un DS213j.

## Installazione

1. Se è installato il vecchio pacchetto `zerotier` (spk7.imnks.com) o il pacchetto `zerotier-one`
   di SynoCommunity, va **disinstallato prima**. Identità e reti restano su disco e vengono spostate
   in automatico, così il node ID non cambia. Se ZeroTier gira nel container Docker
   (`zerotier/zerotier-synology`), va **fermato prima il container**: l'identità viene presa da
   `/volume1/docker/zerotier-one`, `/volume1/docker/zerotier` o `/var/lib/zerotier-one`. Il container
   si rimuove dopo.
2. Centro pacchetti > Installazione manuale > il file `.spk`.
3. La procedura chiede un ID di rete (facoltativo) e, al passo **Avvio automatico e guardiano**, la
   password DSM dell'amministratore. Serve a DSM per creare l'unica attività eseguita da root,
   "zt-syno-net", nell'Utilità di pianificazione. L'attività viene creata e avviata subito.
4. Il nodo va autorizzato nel controller ZeroTier della rete.

## Perché un'attività di root, e cosa fa

DSM 7 non concede a un pacchetto di terze parti né l'esecuzione come root né le capability di
rete: lo abbiamo verificato, DSM rifiuta il pacchetto ("ctrl-script ... should not exist", "tool
capabilities should not exist"). ZeroTier però ha bisogno di `/dev/net/tun` e di `CAP_NET_ADMIN`.
L'attività "zt-syno-net" avvia un piccolo guardiano che:

- ogni 5 secondi carica il modulo `tun` e dà `CAP_NET_ADMIN` all'eseguibile di ZeroTier, anche
  **dopo ogni aggiornamento** (così un aggiornamento ferma ZeroTier solo per pochi secondi);
- sposta una volta sola l'identità e le reti di un vecchio pacchetto ZeroTier, appena quel
  ZeroTier non è più in esecuzione. Fino ad allora il pacchetto non parte: uno ZeroTier senza la
  vecchia identità ne creerebbe una nuova, e il nodo comparirebbe con un indirizzo sconosciuto
  alle sue reti. Se il vecchio ZeroTier è ancora acceso, l'avvio del pacchetto fallisce con un
  messaggio che lo spiega;
- ogni 30 secondi avvia il pacchetto se DSM lo vuole acceso ed è fermo;
- cancella la propria attività e termina quando il pacchetto manca da 30 minuti, perché
  `synopkg uninstall` salta la procedura di disinstallazione che la rimuoverebbe.

All'avvio il guardiano si sposta nel cgroup radice: avviato dalla procedura di installazione
apparterrebbe altrimenti al web server di DSM, e si fermerebbe quando questo si riavvia.

Il testo del guardiano sta **dentro l'attività**, conservata da DSM come root: root non esegue mai
file che il pacchetto può modificare. Root non scrive nemmeno nelle cartelle del pacchetto: legge
attraverso una copia privata che non segue i link, e a scrivere è l'utente del pacchetto. L'unica
modifica di root su un file del pacchetto è `setcap`, che rifiuta i link simbolici. Dentro il pacchetto, un supervisore senza privilegi riavvia
ZeroTier se si ferma o smette di rispondere (controlla sia lo stato del nodo sia l'elenco delle
reti).

### Uscire da una rete

L'app esce da una rete fermando ZeroTier, dimenticando quella rete e riavviandolo: le altre reti si
interrompono per qualche secondo. La via diretta (`zerotier-cli leave` o l'API locale) è evitata di
proposito: con ZeroTier 1.16 sul kernel 4.4 di DSM blocca il daemon fino al riavvio, quindi non va
usata nemmeno da SSH.

### Aggiornamenti

L'aggiornamento si fa dal Centro pacchetti: la procedura guidata rinnova l'attività quando il
guardiano è cambiato, e chiede la password DSM. Gli aggiornamenti automatici di DSM non installano
questo pacchetto, perché non dichiara `silent_upgrade`. Un aggiornamento da riga di comando
(`synopkg install`) salta la procedura, quindi l'attività conserva il guardiano precedente: per
rinnovarlo va reinstallata la stessa versione con Installazione manuale.

### Disinstallazione

La procedura di disinstallazione rimuove l'attività. Identità e reti restano in
`/var/packages/zt-syno-net/var`, così una reinstallazione mantiene lo stesso node ID.

## Uso

Da SSH, come amministratore (`sudo`):

```
sudo zerotier-cli info
sudo zerotier-cli join <id-rete>
sudo zerotier-cli listnetworks
```

## Quando non parte

- `/var/packages/zt-syno-net/var/zt-syno-net.log`: avvio, supervisore, riavvii.
- `/var/log/zt-syno-net-guard.log`: il guardiano di root.
- Se nell'Utilità di pianificazione non c'è l'attività "zt-syno-net" (per esempio perché durante
  l'installazione è stata tolta la spunta), va creata a mano: Attività attivata > Script definito
  dall'utente, utente `root`, evento `Avvio`, poi Esegui. Il comando è quello mostrato dalla
  procedura di installazione: copia il launcher in `/run`, ne verifica lo SHA-256 rispetto a questa build e solo
  allora lo esegue, così root non esegue mai un file che il pacchetto può modificare. Il comando
  cambia quando cambia il guardiano: dopo un aggiornamento di quel tipo va aggiornata l'attività. La creazione automatica fa
  tutto questo da sola.
