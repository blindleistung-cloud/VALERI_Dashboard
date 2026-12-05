#!/usr/bin/env python3
"""
tools/build_pv_profiles.py – erzeugt die PV-Ertragsprofile des PV-Campus
Analysators für den Referenzstandort Hannover aus PVGIS (JRC).

Läuft lokal mit Python 3.8+ ohne Zusatzpakete (nur Standardbibliothek) und
braucht Internetzugang zu re.jrc.ec.europa.eu. Der Browser ruft PVGIS nie auf.

Vorgehen
  1. PVGIS-TMY für Hannover abfragen → welche Jahre bilden das typische
     meteorologische Jahr (je Monat ein Jahr, „months_selected“).
  2. Für jede Ausrichtung des Rasters (Neigung × Azimut) die stündliche
     PV-Leistung „seriescalc“ (1 kWp, loss = 0 %, kristallines Silizium,
     freistehend/aufgeständert) über den Zeitraum der TMY-Jahre abrufen.
  3. Aus den Stundenwerten der jeweils gewählten Monatsjahre ein typisches
     Jahr zusammensetzen (8.760 h, 29. Februar entfällt), Zeitbasis MEZ ohne
     Sommerzeit, Stunde h = Intervall [h, h+1).
  4. Je Neigung eine Datei data/pv/hannover/neigung_<n>.json mit ganzzahligen
     Wh je kWp und Stunde schreiben, dazu index.json mit Metadaten
     (PVGIS-Version, Strahlungsdatenbank, TMY-Monate, Abrufdatum).
  5. .js-Spiegel erzeugen (node tools/build_data_js.js), falls Node vorhanden.

Systemverluste, Verschattung, Wechselrichter-Kappung, Degradation und
Standortfaktor rechnet der Analysator selbst – deshalb hier loss = 0.

Aufruf (im Repository-Hauptordner):
    python3 tools/build_pv_profiles.py
    python3 tools/build_pv_profiles.py --raddatabase PVGIS-SARAH3 --pause 0.4
    python3 tools/build_pv_profiles.py --nur-neigung 30   # schneller Test

Danach:  node tests/run.js  und die Seite öffnen (Tab 3 zeigt „PVGIS“ als Quelle).

Zertifikatsfehler (CERTIFICATE_VERIFY_FAILED), v. a. unter Windows oder hinter
Firmen-Proxy/Virenscanner mit HTTPS-Prüfung:
  - einfach erneut starten: das Skript versucht automatisch den Zertifikatsspeicher
    des Betriebssystems (Paket „truststore“) bzw. „certifi“, falls installiert;
  - sonst einmalig:  py -m pip install truststore   (Windows)
                     python3 -m pip install truststore   (macOS/Linux)
  - oder die CA-Datei des Proxys angeben:  --ca-datei C:/Pfad/firmen-ca.pem
Die Zertifikatsprüfung wird nie abgeschaltet.
"""
import argparse
import datetime as dt
import json
import os
import shutil
import ssl
import subprocess
import sys
import time
import urllib.parse
import urllib.request

API = 'https://re.jrc.ec.europa.eu/api/v5_3/'
STANDORT = {'name': 'Hannover', 'lat': 52.374, 'lon': 9.738}
NEIGUNGEN = [0, 10, 15, 20, 30, 40, 90]
AZIMUTE = [-90, -60, -30, 0, 30, 60, 90]          # 0 = Süd, −90 = Ost, +90 = West (PVGIS „aspect“)
TAGE_MONAT = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
ZIEL = os.path.join(ROOT, 'data', 'pv', 'hannover')
CA_DATEI = None
METHODE = ('Typisches Jahr aus PVGIS-Stundenwerten der TMY-Monatsjahre; 1 kWp, kristallines Silizium, freistehend, loss = 0 %. '
           'Systemverluste, Verschattung, Kappung, Degradation und Standortfaktor rechnet der Analysator.')
ZEITBEZUG = ('PVGIS-SARAH liefert Momentanwerte zum Aufnahmezeitpunkt (hh:10 UTC). Wert der Stunde [h, h+1) MEZ = '
             'Momentanwert zur Intervallmitte h:30, linear zwischen den Zeitstempeln interpoliert.')


def _kontexte(ca_datei=None):
    """SSL-Kontexte in der Reihenfolge, in der sie versucht werden (immer mit Prüfung)."""
    if ca_datei:
        yield 'CA-Datei ' + ca_datei, ssl.create_default_context(cafile=ca_datei)
        return
    yield 'Python-Standard', ssl.create_default_context()
    try:  # Zertifikatsspeicher des Betriebssystems inkl. Nachladen fehlender Wurzelzertifikate
        import truststore
        yield 'truststore (Betriebssystem)', truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    except ImportError:
        pass
    try:
        import certifi
        yield 'certifi', ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        pass


_KONTEXT = None   # (Name, Kontext) – der erste, der funktioniert hat


def _ist_zertifikatsfehler(e):
    grund = getattr(e, 'reason', e)
    return isinstance(grund, ssl.SSLCertVerificationError) or 'CERTIFICATE_VERIFY_FAILED' in str(e)


def _oeffnen(url, ca_datei=None):
    global _KONTEXT
    req = urllib.request.Request(url, headers={'User-Agent': 'VALERI-PV-Campus-Profilerzeugung/1.0'})
    kandidaten = [_KONTEXT] if _KONTEXT else list(_kontexte(ca_datei))
    letzter = None
    for name, ktx in kandidaten:
        try:
            with urllib.request.urlopen(req, timeout=120, context=ktx) as r:
                daten = json.loads(r.read().decode('utf-8'))
            if _KONTEXT is None:
                _KONTEXT = (name, ktx)
                if name != 'Python-Standard':
                    print('  (Zertifikate über %s geprüft)' % name)
            return daten
        except Exception as e:  # noqa: BLE001
            if not _ist_zertifikatsfehler(e):
                raise
            letzter = e
    raise ZertifikatFehler(letzter)


class ZertifikatFehler(Exception):
    pass


HILFE_ZERTIFIKAT = """
Das TLS-Zertifikat von re.jrc.ec.europa.eu konnte nicht geprüft werden.
Abhilfe (eine davon genügt):
  1. Paket truststore installieren und erneut starten:
       Windows:        py -m pip install truststore
       macOS/Linux:    python3 -m pip install truststore
  2. macOS mit Python von python.org: „Install Certificates.command“ im Ordner
     /Applications/Python 3.x ausführen.
  3. Hinter Firmen-Proxy/Virenscanner: dessen CA-Zertifikat (PEM) angeben:
       --ca-datei PFAD\\zur\\ca.pem
"""


def abrufen(endpunkt, params, versuche=4, pause=2.0, ca_datei=None):
    url = API + endpunkt + '?' + urllib.parse.urlencode(params)
    for i in range(versuche):
        try:
            return _oeffnen(url, ca_datei)
        except ZertifikatFehler as e:
            sys.exit('PVGIS-Abruf fehlgeschlagen: %s\n%s' % (e, HILFE_ZERTIFIKAT))
        except Exception as e:  # noqa: BLE001 – Netzfehler, Rate-Limit
            if i == versuche - 1:
                raise RuntimeError('PVGIS-Abruf fehlgeschlagen: %s\n%s' % (e, url))
            warte = pause * (2 ** i)
            print('  … Fehler (%s), neuer Versuch in %.0f s' % (e, warte), file=sys.stderr)
            time.sleep(warte)


def tmy_monate(raddb):
    # TMY-Endpunkt nutzt die Standard-Strahlungsdatenbank der API-Version (Europa: PVGIS-SARAH3)
    d = abrufen('tmy', ca_datei=CA_DATEI, params={'lat': STANDORT['lat'], 'lon': STANDORT['lon'], 'outputformat': 'json'})
    monate = d['outputs']['months_selected']
    sel = {int(m['month']): int(m['year']) for m in monate}
    if sorted(sel) != list(range(1, 13)):
        raise RuntimeError('Unerwartete TMY-Antwort: %r' % monate)
    meta = d.get('meta', {})
    return sel, d.get('inputs', {}), meta


def stundenreihe(raddb, neigung, azimut, jahr_von, jahr_bis):
    d = abrufen('seriescalc', ca_datei=CA_DATEI, params={
        'lat': STANDORT['lat'], 'lon': STANDORT['lon'], 'raddatabase': raddb,
        'startyear': jahr_von, 'endyear': jahr_bis,
        'pvcalculation': 1, 'peakpower': 1, 'loss': 0, 'pvtechchoice': 'crystSi', 'mountingplace': 'free',
        'angle': neigung, 'aspect': azimut, 'outputformat': 'json'
    })
    werte, minute = {}, None
    for z in d['outputs']['hourly']:
        # Zeit in UTC, z. B. „20120115:1310“. Bei PVGIS-SARAH sind die Werte Momentanwerte zum
        # Zeitpunkt der Satellitenaufnahme (hier hh:10), keine Stundenmittel.
        t = dt.datetime.strptime(z['time'][:13], '%Y%m%d:%H%M') + dt.timedelta(hours=1)   # → MEZ
        minute = t.minute
        werte[(t.year, t.month, t.day, t.hour)] = float(z['P'])                             # W bei 1 kWp
    return werte, minute or 0, d.get('inputs', {}), d.get('meta', {})


def stundenmittel(werte, minute, j, m, tag, h):
    """Näherung des Mittels über [h, h+1) MEZ: Momentanwert zur Intervallmitte h:30,
    linear zwischen den Zeitstempeln h:mm und (h+1):mm interpoliert."""
    t = dt.datetime(j, m, tag, h)
    t2 = t + dt.timedelta(hours=1)
    a = werte.get((j, m, tag, h), 0.0)
    b = werte.get((t2.year, t2.month, t2.day, t2.hour), 0.0)
    w = (30 - minute) / 60.0          # Anteil des folgenden Stempels (mm = 10 → 1/3)
    return (1 - w) * a + w * b


def typisches_jahr(werte, monate, minute):
    out = []
    for m in range(1, 13):
        j = monate[m]
        for tag in range(1, TAGE_MONAT[m - 1] + 1):
            for h in range(24):
                out.append(int(round(stundenmittel(werte, minute, j, m, tag, h))))
    assert len(out) == 8760
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--raddatabase', default='PVGIS-SARAH3')
    ap.add_argument('--pause', type=float, default=0.3, help='Pause zwischen Abrufen in s (PVGIS: max. 30 Abrufe/s)')
    ap.add_argument('--nur-neigung', type=int, help='nur diese Neigung abrufen (Test)')
    ap.add_argument('--ziel', default=None, help='Zielordner (Standard: data/pv/hannover)')
    ap.add_argument('--ca-datei', default=None, help='CA-Zertifikat (PEM) z. B. eines Firmen-Proxys')
    args = ap.parse_args()
    global ZIEL, CA_DATEI
    CA_DATEI = args.ca_datei
    if args.ziel:
        ZIEL = os.path.abspath(args.ziel)

    os.makedirs(ZIEL, exist_ok=True)
    print('TMY-Monate für %s (%s) …' % (STANDORT['name'], args.raddatabase))
    monate, tmy_inputs, _ = tmy_monate(args.raddatabase)
    jahr_von, jahr_bis = min(monate.values()), max(monate.values())
    print('  ', ', '.join('%02d/%d' % (m, monate[m]) for m in range(1, 13)))

    neigungen = [args.nur_neigung] if args.nur_neigung is not None else NEIGUNGEN
    dateien, summen, pv_inputs, pv_meta = [], {}, {}, {}
    for n in neigungen:
        azimute = [0] if n == 0 else AZIMUTE
        profile = {}
        for a in azimute:
            print('Neigung %2d°, Azimut %+3d° …' % (n, a))
            werte, minute, pv_inputs, pv_meta = stundenreihe(args.raddatabase, n, a, jahr_von, jahr_bis)
            profile[str(a)] = typisches_jahr(werte, monate, minute)
            summen['%d/%d' % (n, a)] = round(sum(profile[str(a)]) / 1000, 1)
            time.sleep(args.pause)
        datei = {
            'schemaVersion': 1, 'art': 'pv-profil', 'standort': STANDORT, 'neigung': n,
            'azimute': azimute, 'einheit': 'Wh je kWp und Stunde (loss = 0 %)',
            'zeitbasis': 'MEZ ohne Sommerzeit, Index 0 = 01.01. 00:00–01:00, 8760 Stunden, ohne 29.02.',
            'profile': profile
        }
        name = 'neigung_%d' % n
        with open(os.path.join(ZIEL, name + '.json'), 'w', encoding='utf-8') as f:
            json.dump(datei, f, ensure_ascii=False, separators=(',', ':'))
        dateien.append('pv/hannover/' + name)

    index = {
        'schemaVersion': 1, 'art': 'pv-profile-index', 'quelle': 'pvgis',
        'standort': STANDORT,
        'neigungen': neigungen, 'azimute': AZIMUTE, 'dateien': dateien,
        'pvgis': {
            'api': API, 'raddatabase': args.raddatabase,
            'version': 'PVGIS 5.3 (API v5_3)',
            'meteo_data': pv_inputs.get('meteo_data', {}),
            'pv_module': pv_inputs.get('pv_module', {}),
            'mounting_system': pv_inputs.get('mounting_system', {}),
            'tmy_monate': {str(m): monate[m] for m in range(1, 13)},
            'tmy_inputs': tmy_inputs
        },
        'methode': METHODE,
        'zeitbezug': ZEITBEZUG,
        'zeitstempelMinuteMEZ': minute,
        'jahressummeKWhkWp': summen,
        'erzeugt': dt.date.today().isoformat(),
        'werkzeug': 'tools/build_pv_profiles.py'
    }
    with open(os.path.join(ZIEL, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump(index, f, ensure_ascii=False, indent=1)

    groesse = sum(os.path.getsize(os.path.join(ZIEL, x)) for x in os.listdir(ZIEL) if x.endswith('.json'))
    print('Fertig: %d Dateien, %.2f MB JSON in %s' % (len(dateien) + 1, groesse / 1e6, os.path.relpath(ZIEL, ROOT)))
    print('Süd 30° (loss = 0 %%): %s kWh/kWp' % summen.get('30/0', '–'))

    if args.ziel:
        return
    if shutil.which('node'):
        subprocess.run(['node', os.path.join(ROOT, 'tools', 'build_data_js.js')], check=True)
    else:
        print('Hinweis: Node.js nicht gefunden – .js-Spiegel bitte mit „node tools/build_data_js.js“ erzeugen.')


if __name__ == '__main__':
    main()
