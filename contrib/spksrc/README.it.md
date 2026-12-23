# zerotier-one per SynoCommunity (spksrc)

[English](README.md) | Italiano

Questa cartella è la ricetta che contribuiamo a [SynoCommunity/spksrc](https://github.com/SynoCommunity/spksrc),
così ZeroTier arriva a tutti i possessori di un Synology dalla sorgente di pacchetti della
community, non solo da SpkForge. Ricalca la struttura di spksrc:

| Percorso | Cosa contiene |
|---|---|
| `cross/zerotier/` | compila ZeroTierOne (solo client, MPL-2.0) con i toolchain di Synology |
| `spk/zerotier-one/` | il pacchetto: definizione del servizio, supervisore, wrapper della CLI, regola firewall, procedure guidate, app DSM, icona |
| `mk/spksrc.spk/scheduled-task/texts/ita.json` | testi italiani per la procedura delle attività pianificate di spksrc |
| `generate.ts` | rigenera icona, procedure guidate EN/IT, launcher del guardiano e app DSM dai sorgenti di SpkForge |

Una volta accolta in spksrc, la ricetta ne segue la licenza (BSD-3-Clause).

## Nome del pacchetto

In SynoCommunity il pacchetto si chiama **`zerotier-one`**, come il programma a monte. Il nome è
volutamente diverso da quello degli altri due pacchetti ZeroTier che si trovano sui NAS Synology:

- `zerotier`: il vecchio pacchetto della community (spk7.imnks.com, chiusa a novembre 2026), di cui
  molti NAS hanno ancora `/var/packages/zerotier`;
- `zt-syno-net`: la build SpkForge dello stesso codice.

Con lo stesso nome il Centro pacchetti proporrebbe l'uno come aggiornamento dell'altro, con utenti
del pacchetto diversi. Ciascuno dei tre cede la propria identità agli altri: il guardiano prende
identità e reti degli altri due, così il NAS mantiene l'ID del nodo passando dall'uno all'altro.

## Perché adesso può essere accettata

SynoCommunity ha una richiesta aperta per ZeroTier dal 2016 (issue 2490). Un tentativo del 2018
(PR 3458) si è fermato perché ZeroTier "deve girare come root". Questo pacchetto non fa girare
niente come root:

- il servizio gira come `sc-zerotier-one` (`SERVICE_USER = auto`) con `zerotier-one -U`, sotto un
  supervisore che lo riavvia se termina o smette di rispondere;
- servono `/dev/net/tun` e `CAP_NET_ADMIN`/`CAP_NET_RAW` sul proprio eseguibile. DSM 7 non dà ai
  pacchetti di terze parti alcun modo di ottenerli, quindi il pacchetto usa il framework delle
  attività pianificate di spksrc (`SCHEDULED_TASK_BOOTUP`): la sua procedura crea, con la password
  dell'amministratore, una sola attività all'avvio eseguita da root, `zerotier-one-bootup`.
  L'attività esegue un piccolo guardiano, che non scrive mai nelle cartelle del pacchetto.
  Il guardiano carica `tun`, ridà la capability dopo ogni installazione o aggiornamento, prende
  l'identità di un pacchetto ZeroTier precedente e avvia il pacchetto quando DSM lo vuole acceso.
  Dopo una disinstallazione da riga di comando, che salta la procedura guidata, il guardiano
  cancella l'attività quando il pacchetto manca da 30 minuti;
- nessuna dipendenza da altri pacchetti, nessun intermediario di privilegi, nessuna firma che possa
  scadere.

## Compilarla come fa SynoCommunity

Il workflow `spksrc recipe` di questo repository copia la ricetta in un checkout pulito di spksrc
e la compila nell'immagine ufficiale `ghcr.io/synocommunity/spksrc` per x64, aarch64, armv7 ed
evansport (DSM 7.1) e x64 (DSM 7.2). Su comcerto2k (DSM 7.1) controlla che la ricetta venga
rifiutata, perché il compilatore di quel toolchain è troppo vecchio per ZeroTier. A mano, in un checkout di spksrc:

```
cp -r contrib/spksrc/cross/zerotier spksrc/cross/
cp -r contrib/spksrc/spk/zerotier-one spksrc/spk/
cp -r contrib/spksrc/mk/. spksrc/mk/
cd spksrc && make setup
make -C cross/zerotier digests
make -C spk/zerotier-one arch-x64-7.2
```

## Prove fatte

Il 24/12/2026 la ricetta sul framework delle attività pianificate è stata provata dal Centro pacchetti
su DSM 7.2.2-72806 (DS723+ virtuale), con la build spksrc x64-7.2
`zerotier-one_x64-7.2_1.16.2-1.spk`. La build SpkForge `zt-syno-net` era stata disinstallata poco
prima, conservando i dati:

- nuova installazione: attività `zerotier-one-bootup` creata dalla procedura, servizio in funzione 2
  secondi dopo l'installazione come `sc-zerotier-one`; il guardiano ha preso da solo l'identità del
  nodo e la rete è tornata con lo stesso indirizzo e MAC;
- l'app DSM si apre e mostra il nodo e la sua rete; il NAS risponde al ping attraverso ZeroTier;
- dopo un `kill -9` di ZeroTier il supervisore lo riavvia;
- il campo password della procedura non viene salvato nei file del pacchetto né nei registri dei
  pacchetti;
- aggiornamento (lo stesso SPK installato di nuovo): ZeroTier fermo per 9 secondi, stessa identità,
  permesso di rete ridato al nuovo eseguibile;
- disinstallazione conservando i dati: pacchetto e attività rimossi, identità e reti rimaste.

Non ancora provati: l'aggiornamento a una versione superiore, il riavvio del NAS, le build a 32 bit e
ARM e DSM 7.1 su un NAS vero.

La prima versione della ricetta, che aveva una procedura propria, ha superato gli stessi tre passaggi
il 16/11/2026 sullo stesso sistema.

## Invio

Inviata a SynoCommunity, in revisione: [SynoCommunity/spksrc#7794](https://github.com/SynoCommunity/spksrc/pull/7794).
La ricetta si sviluppa in questa cartella. Quando cambia, il ramo della pull request si aggiorna da
qui.
