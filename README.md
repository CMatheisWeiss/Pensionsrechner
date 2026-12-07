# 📈 Pensionsrechner – Hofübergabe & Familieneinkommen

Ein schlankes, datenschutzfreundliches Web-Tool (PWA) zum direkten Vergleich zwischen dem laufenden Einkommen aus **Landwirtschaft + Urlaub am Bauernhof** und mehreren **Pensions-Optionen** – inklusive **sofortiger Hofübergabe** und Darstellung des gesamten **Familieneinkommens**.

Gebaut mit reinem HTML, CSS und Vanilla JavaScript – ohne Frameworks, ohne Server, 100 % offline-fähig und optimiert für **Smartphone, Tablet, Desktop und PDF-Druck**.

---

## ✨ Funktionen

- **Exakte Netto-Berechnung (Österreich / SVS):**
  - Landwirtschaft & Urlaub am Bauernhof als **Jahres-Nettoeinkommen**
  - Monatliche Pension Netto mit exakt **14 Auszahlungen pro Jahr** (inkl. aliquoter Sonderzahlungen)
  - Frei wählbares **Start- und Enddatum** (+ Live-Schieberegler direkt unter dem Graphen)
  - **Durchschnittliche Inflation (% pro Jahr)**: alle Einkommen steigen jährlich mit der Inflation; umschaltbar zwischen **Nominal (inkl. Inflation)** und **Heutiger Kaufkraft (Real)**
- **Beliebig viele Pensions-Optionen vergleichen:**
  - Optionen hinzufügen, umbenennen, duplizieren, ein-/ausblenden oder löschen
  - Optional: Referenzlinie **„Weiterbetrieb ohne Pension“** und einmalige Übergabe-Effekte (+/- €)
- **Zwei Perspektiven auf Knopfdruck:**
  - **👤 Persönlich:** Mit Pensionsantritt fällt der Betrieb durch Übergabe auf 0 €, die 14×-Pension läuft.
  - **👨‍👩‍👦 Familieneinkommen (Gesamt):** Mit Hofübergabe führt die Hofnachfolge das Betriebseinkommen weiter (Standard 100 %, unter *Erweitert* anpassbar) – die Pension kommt für die Familie **oben drauf**.
- **Visuelle Auswertung & Entscheidungs-Check:**
  - Interaktiver Retina-SVG-Graph (**Kumuliertes Gesamteinkommen** & **Monatliches Ø-Einkommen**) mit Touch- & Maus-Fadenkreuz
  - Automatische **Break-Even-Analyse** (ab welchem Monat/Jahr bzw. Alter überholt eine Option die andere?)
  - **Arbeitszeit- & Stundenlohn-Check** (optional): zeigt eingesparte Arbeitsstunden und effektiven Mehrverdienst pro Arbeitsstunde beim Weiterarbeiten
  - **Jahresübersicht-Tabelle**, nativer **Excel-Export (`.xlsx`)** mit 3 Arbeitsblättern (*Übersicht*, *Persönlich*, *Familie*), **CSV-Export**, **JSON-Backup (Export/Import)** und **Druck-/PDF-Ansicht**

---

## 💻 Lokal starten

Da es sich um eine reine Web-App handelt, reicht entweder ein Doppelklick auf `index.html` – oder (für volle PWA-Funktion inkl. Service Worker) ein kleiner lokaler Webserver im Projektordner:

```powershell
python -m http.server 8080
```
Danach im Browser öffnen: `http://localhost:8080`

---

## 🚀 Kostenlos auf GitHub Pages veröffentlichen (für Smartphone & Tablet)

1. Erstelle auf [github.com](https://github.com) ein neues Repository, z. B. `Pensionsrechner`.
2. Lade diesen Projektordner per Git hoch:
   ```powershell
   git init
   git add .
   git commit -m "Erste Version Pensionsrechner"
   git branch -M main
   git remote add origin https://github.com/<DEIN-BENUTZERNAME>/Pensionsrechner.git
   git push -u origin main
   ```
3. Aktiviere in GitHub unter **Settings → Pages**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main`, Ordner `/ (root)` → **Save**
4. Nach ca. 1–2 Minuten ist die App erreichbar unter:
   `https://<DEIN-BENUTZERNAME>.github.io/Pensionsrechner/`
5. **Auf Smartphone/Tablet installieren:**
   - **Android (Chrome):** URL öffnen → oben rechts auf **„Installieren“** oder im Menü (`⋮`) auf **„Zum Startbildschirm hinzufügen“**.
   - **iPhone / iPad (Safari):** URL öffnen → Teilen-Symbol → **„Zum Home-Bildschirm“**.

---

## 🔒 Datenschutz

Alle eingegebenen Einkommen und Pensionswerte bleiben **ausschließlich lokal auf deinem Gerät** (`localStorage`). Es werden keinerlei Daten an externe Server übertragen.
