# Fork-Notizen

Stand: 29.12.2026. Diese Datei gehört zum Fork `be-nj/webmail` und nicht nach
upstream (`bulwarkmail/webmail`). Sie beantwortet: *Was ist in diesem Fork
eigen?* und *Was ist noch offen?*

Die Begriffe rund um Absendervertrauen stehen in [CONTEXT.md](CONTEXT.md), die
Begründung für „Logos nur aus geprüften Marken, kein Favicon“ in
[docs/adr/0001](docs/adr/0001-sender-images-only-from-verified-marks.md).

---

## 1. Stand

Arbeitszweig: **`benj/on-1.26.3`** = Upstream `1.26.3` (Zweig `release/1.26`) plus die Commits
unten, einer pro Funktion. Live auf `webmail.beckm4nn.de` (Komodo-Stack
`stalwart`, Dienst `bulwark`), sobald er Default-Branch auf git.beckm4nn.net
ist; Image-Tag = Commit-Hash.

1.23.0 braucht Stalwart 1.0.3 oder neuer. Upstream hat große Dateien zerlegt
(`email-viewer.tsx`, `calendar-store.ts`, `settings-store.ts`); der Fork-Code
sitzt jetzt in `reader-sender-header.tsx`, `mv-conversation.tsx`,
`list-row-parts.tsx` (`useRowPeople`), `use-conversation-external-content.ts`,
`hooks/use-email-body-html.ts`, `hooks/use-effective-attachments.ts`,
`hooks/use-cid-blob-urls.ts`, `stores/calendar/slices/events.ts` und
`stores/settings-state.ts` / `settings-blob.ts`.

Upstream ab 1.24 hat den Avatar umgebaut (Bild erst nach dem Laden, Logo der
Organisationsdomain, `brandExact`, Admin-Schalter `bimiRequireCertificate`).
Der Fork setzt seine Regeln dort obendrauf: kein Favicon, eigener Schalter
`senderBimiLogos`, Freemail ausgenommen, `&trusted=1` für Trusted Senders.
Den Admin-Schalter ersetzt in der Admin-Oberfläche ein Hinweis; `/api/bimi`
verlangt das Zertifikat immer.

Vorgänger bleiben als Referenz liegen: `benj/on-1.23.0` (bis 29.12.2026
live), `benj/on-1.21.3` (bis 17.12.2026
live), `benj/on-1.21.3-full` (derselbe Stand
mit allen Mountain-View-Änderungen, 63 Commits), `benj/on-1.20.0` (bis
22.11.2026 live, von `on-1.17.1` aus gebaut), `benj/on-1.19.1`,
`benj/on-1.19.0`, `benj/on-1.18.0-lean` und älter.

## 2. Was der Fork gegenüber upstream enthält

| Commit | Was |
|---|---|
| `fix(composer): stop drafts …` | Entwürfe speichern keine halb getippten Empfänger; ein gespeicherter Name, der die Adresse wiederholt, verdoppelt sich beim Öffnen nicht |
| `feat(sender-trust): brand logos …` | **Kein Favicon** als Absenderbild. Markenlogo (BIMI) nur mit Zertifikat, nie für Freemail, kein Häkchen neben dem Namen, eigener Schalter. Ohne Zertifikat nur für Trusted Senders (`&trusted=1`, nur mit Sitzung). **Trusted Senders** sind eine eigene, von Hand gepflegte Liste („Als vertraut markieren“ in den Details einer Mail mit DMARC-Pass, oder Einstellungen > Datenschutz); Handschlag am Avatar, Chip im Details-Panel, rote Warnung bei gefälschter vertrauter Adresse. Upstreams Liste heißt „Bilder immer laden von“ |
| `feat(calendar): move an event …` | Termin in einen Kalender eines anderen Kontos verschieben (z. B. Familienkalender des Gruppenkontos): übrige Änderungen speichern, Kopie mit derselben UID im Zielkonto, Original löschen, bei Fehler Kopie zurücknehmen. Angehängte Dateien werden ins Zielkonto kopiert; klappt das nicht, bleibt der Termin, wo er ist. Ein einzelnes Vorkommen kann nicht allein umziehen |
| `feat(theme): use Roboto …` | Roboto als App-Schrift, selbst gehostet |
| `fix(avatar): read surname-first …` | Initialen: „Nachname, Vorname“, Rechtsformen („GmbH & Co. KG“), Klammerzusätze und Zahlen |
| `fix(i18n): say "1 file" …` | „1 Datei“ statt „1 Dateien“ in der Anhang-Zusammenfassung |
| `ci: build and deploy …` | Pipeline auf git.beckm4nn.net (`.forgejo/workflows/ci.yml`) |

In **Bulwark Lite** (statischer Build ohne Server) gibt es `/api/bimi` nicht:
dort sind Markenlogo und Schalter ausgeblendet.

**Catch-all-Absender brauchen keinen Fork-Code.** Upstream wählt beim
Antworten die Adresse, an die die Mail ging (Einstellungen > Verfassen >
„Antwortadresse automatisch wählen“ > „Jede Adresse auf meinen Domains“,
Standard), und neue Mails gehen über „Überschreiben“ im Absenderfeld des
Composers. Stalwart lehnt den fremden Envelope ab, Bulwark sendet dann mit
der Adresse der Identität als Envelope und der Catch-all-Adresse im From.
Voraussetzung: pro Catch-all-Domain eine echte Adresse samt Identität.
Begründung und Test: `homelab/stalwart/CATCHALL-MASKED-EMAIL.md`. Der
Catch-all-Code in `benj/on-1.20.0` hing an einer Capability des
Stalwart-Forks, den es seit dem 08.11.2026 nicht mehr gibt.

## 3. Was nicht mehr im Fork ist

Am 29.12.2026 (1.26.3) entfallen, weil upstream es inzwischen selbst kann:

- **Vertraute Absender laden Bilder nur bei bestandener Prüfung** (1.26.0,
  `lib/sender-doubt.ts`). Upstream ist etwas großzügiger: Mails ohne eigenes
  SPF/DKIM eines kleinen Absenders laden noch, solange nichts fehlschlägt.
- **Ordner-ID wie `de` als Mount-Präfix** (`localeSegmentIndex`).
- **Fotos zwischen Textteilen** (Apple Mail/iPhone). Upstream zeigt alle
  Teile in Reihenfolge, listet die Fotos aber zusätzlich als Anhang.
- **Geteilte Postfächer in Mountain View** immer in der Sidebar (#2275).

Am 17.12.2026 (1.23.0) entfallen, weil upstream es seit 1.22.0 selbst kann:

- **Termin aus Mail erstellen** (#1579): „Termin erstellen…“ im Menü der
  Nachricht, mit Betreff und Link zurück zur Mail. Upstream hängt die Mail
  nicht als `.eml` an; das konnte nur der Fork.
- **Anhänge und Links eines Termins** (#1597). Upstream zeigt auch Dateien an
  und lädt sie hoch. Links ohne Dateinamen erscheinen dort nicht als Anhang.

Am 22.11.2026 (1.21.3) entfallen, auf Wunsch und weil Mountain View Google zu
sehr nachbaut. Alles steht noch in `benj/on-1.21.3-full`:

- **Alle Mountain-View-Änderungen:** Absender-Avatar in Listenzeilen,
  zweizeilige Listenzeilen (`mvRowLines`), Anhänge unter dem Text, geteilte
  Postfächer ohne „Mehr“ und eigene Konto-Zeile, „Mit Stern“ als aktiver
  Eintrag, Suchfeld leeren schließt die Nachricht, Suchfeld bündig,
  Büroklammer neben Chips, Lese-Buttons der Auswahl, Zeilenhöhe nach Dichte.
  Mountain View ist jetzt upstreams Fassung. Geblieben ist nur der Handschlag
  auf den eingeklappten Nachrichten einer Konversation.
- **⋮ pro Nachricht in der Konversation.** Upstream hat dort Antworten, Allen
  antworten, Weiterleiten, Drucken und das Details-Panel (#1744). Pro
  Nachricht fehlen: Als Anhang weiterleiten, Als ungelesen markieren,
  Quelltext, Export als `.eml`.
- **Eigene Anhang-Karten.** Upstream zeichnet Kacheln mit Vorschau
  (`ReaderAttachments`), immer unter dem Kopf.
- **Standardwerte** Mountain View und „Suche leeren beim Ordnerwechsel“ aus
  `benj/on-1.20.0`. Beides sind synchronisierte Einstellungen; wer sie gesetzt
  hat, behält sie.

Früher entfallen, weil upstream es selbst kann: die BIMI-Route und -Prüfung
(1.19.1), „Allen antworten“ an jeder Nachricht (#1404), zurück zur Liste nach
Archivieren (#1458), Authentication-Results in der Liste (#1439), Warnschild
statt Absenderbild (#1439), Suche bei offener Nachricht (#1468), das Limit pro
Aufrufer für `/api/bimi` (1.21.2), der DMARC-Parser (1.11.1), die
Empfängerprüfung im Composer (1.13).

## 4. Wissenswertes

- **Authentication-Results nur vom eigenen Server:** upstream wertet den Header
  seit 1.21.3 nur, wenn der empfangende Stalwart ihn geschrieben hat
  (`authenticationResultsOnReceipt`, `useBrandDomain`). Markenlogo und
  Handschlag hängen daran; `senderTrustSignal` und `passedDmarcForFrom`
  bekommen die Domain aus `useBrandDomain`, weil eine Listenzeile den Beleg
  nicht selbst trägt. Eine importierte Nachricht gibt kein Urteil.
- **Einstellungen** zu Absendern liegen bei upstream auf „Datenschutz“
  (`privacy-settings.tsx`), das Details-Panel ist `message-details.tsx`; dort
  sitzen BIMI-Schalter, „Vertraute Absender“, Chip und „Als vertraut
  markieren“.
- **Upstream-Tests**, die Favicon, Häkchen oder ein Logo ohne Zertifikat
  erwarten, sind an die Fork-Regel angepasst; `bimiRequireCertificate` wird
  nirgends mehr gelesen. Neue Einstellungen müssen in `lib/settings-schema.ts`
  und in `SHARED_SETTINGS` (`lib/plugin-sandbox/host-api-app.ts`) stehen,
  neue Texte in jeder Sprache unter `locales/`.
- **Stalwart schreibt** `dmarc=<result> header.from=<domain> policy.dmarc=…`
  (Crate `mail-auth`), die Ausrichtungsprüfung verlässt sich darauf.
- **Termin-Anhänge per `blobId`** nimmt Stalwart inzwischen an (die Fähigkeit
  `urn:ietf:params:jmap:blob` nennt `CalendarEvent`); upstream speichert Dateien
  so. Blobs gehören zum Konto, deshalb kopiert der Umzug in ein anderes Konto
  sie (`linksForAccount`).
- **Entrust-Marken** (z. B. Lieferando) bleiben ungeprüft: Die Root ist nicht
  mitgeliefert, Apple misstraut Entrust-Zertifikaten ab 15.11.2024.
- **Upstream-Absenderprüfung** (`getSenderVerification`): „Absender nicht
  bestätigt“, wenn weder SPF noch DKIM bestehen, „Absenderprüfung
  fehlgeschlagen“ bei DMARC-Fail. `failsSenderCheck` nutzt beides.
- **Neue Container ohne Volume** stehen im Setup-Modus (503 auf allen
  API-Routen). Für lokale Smoke-Tests `-e JMAP_SERVER_URL=https://mail.example.com`.
- **Tests lokal mit Node 24:** `sw-offline-shell`, `auth-store-login-first-data`
  und `telemetry-desktop` („finds the collector“) scheitern auch auf
  unverändertem upstream. Die CI läuft mit Node 22.

## 5. Offen

1. **Termin mit Datei in ein anderes Konto verschieben** in der echten App
   prüfen.
2. **Fotos zwischen Textteilen** mit einer echten iPhone-Mail prüfen: Bild im
   Text, Text danach, kein doppelter Anhang.
3. **Upstream, nur auf Nachfrage, nichts ungefragt öffentlich:**
   - Trusted-Senders-Fix als **private** Meldung an dev@bulwarkmail.org
     (CONTRIBUTING.md verlangt das für Sicherheitsthemen).
   - Pfad-Präfix-Bug als kleiner, eigener PR.
4. **Stalwart: fremde Authentication-Results bei angemeldeter Einlieferung.**
   Eine Mail, die ein Konto dieses Servers per Submission an ein anderes
   schickt, bekommt von Stalwart keinen eigenen Authentication-Results-Header,
   und ein mitgeschickter bleibt stehen (im Integrations-Stack geprüft am
   13.10.2026). Ein Kontoinhaber kann so einen DMARC-Pass für fremde Domains
   vortäuschen (Markenlogo, Handschlag). Upstreams Prüfung seit 1.21.3
   (Received-Zeile über dem Header) fängt das nicht, siehe Kommentar an
   `authenticationResultsOnReceipt`. Abhilfe nur im Stalwart: auch bei
   Submission einen eigenen Header setzen oder fremde entfernen.
