#!/usr/bin/env python3
"""
tools/build_wetter.py – erzeugt die stündliche Außentemperatur für den
Referenzstandort Hannover (Seite „Zukünftiger Strombedarf“, #53).

Gleiches Wetterjahr wie die PV-Profile: Die Temperatur (T2m, ERA5) kommt aus
derselben PVGIS-Abfrage „seriescalc“ wie die PV-Leistung, mit denselben
TMY-Monatsjahren (aus data/pv/hannover/index.json) und derselben Zeitbasis
(MEZ ohne Sommerzeit, Wert der Stunde [h, h+1) = Momentanwert zur
Intervallmitte, linear interpoliert). So stimmt der Zusammenhang
„kalter, trüber Wintertag = hohe Wärmepumpenlast + wenig PV“.

Läuft lokal mit Python 3.8+ ohne Zusatzpakete und braucht Internetzugang zu
re.jrc.ec.europa.eu. Der Browser ruft PVGIS nie auf.

Aufruf (im Repository-Hauptordner):
    python3 tools/build_wetter.py
    python3 tools/build_wetter.py --tmy-neu     # TMY-Monate neu bei PVGIS abfragen

Danach:  node tools/build_data_js.js  (geschieht automatisch, falls Node vorhanden)
"""
import argparse
import datetime as dt
import json
import os
import shutil
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_pv_profiles as pv  # noqa: E402  – gleiche Abruf-, Zertifikats- und Zeitlogik

ROOT = pv.ROOT
ZIEL = os.path.join(ROOT, 'data', 'wetter', 'hannover')
PV_INDEX = os.path.join(ROOT, 'data', 'pv', 'hannover', 'index.json')
HEIZGRENZE = 15.0


def temperaturreihe(raddb, jahr_von, jahr_bis):
    """Stündliche T2m in °C aus seriescalc (gleiche Abfrage wie die PV-Profile, Neigung 0°)."""
    d = pv.abrufen('seriescalc', ca_datei=pv.CA_DATEI, params={
        'lat': pv.STANDORT['lat'], 'lon': pv.STANDORT['lon'], 'raddatabase': raddb,
        'startyear': jahr_von, 'endyear': jahr_bis,
        'pvcalculation': 1, 'peakpower': 1, 'loss': 0, 'pvtechchoice': 'crystSi', 'mountingplace': 'free',
        'angle': 0, 'aspect': 0, 'outputformat': 'json'
    })
    werte, minute = {}, None
    for z in d['outputs']['hourly']:
        t = dt.datetime.strptime(z['time'][:13], '%Y%m%d:%H%M') + dt.timedelta(hours=1)   # UTC → MEZ
        minute = t.minute
        werte[(t.year, t.month, t.day, t.hour)] = float(z['T2m'])
    return werte, minute or 0, d.get('inputs', {})


def stundenmittel(werte, minute, j, m, tag, h):
    """Wie build_pv_profiles.stundenmittel, aber ohne Ersatzwert 0 (Temperatur): fehlt der
    Folgewert (Jahresende eines TMY-Monats), gilt der Wert zum Zeitstempel."""
    t2 = dt.datetime(j, m, tag, h) + dt.timedelta(hours=1)
    a = werte.get((j, m, tag, h))
    b = werte.get((t2.year, t2.month, t2.day, t2.hour), a)
    if a is None:
        a = b
    w = (30 - minute) / 60.0
    return (1 - w) * a + w * b


def typisches_jahr(werte, monate, minute):
    out = []
    for m in range(1, 13):
        j = monate[m]
        for tag in range(1, pv.TAGE_MONAT[m - 1] + 1):
            for h in range(24):
                out.append(round(stundenmittel(werte, minute, j, m, tag, h), 1) + 0.0)  # + 0.0: keine -0.0 im JSON
    assert len(out) == 8760
    return out


def kennwerte(temp):
    imin = min(range(len(temp)), key=lambda i: temp[i])
    imax = max(range(len(temp)), key=lambda i: temp[i])
    return {
        'mittelC': round(sum(temp) / len(temp), 2),
        'minC': temp[imin], 'minStunde': imin,
        'maxC': temp[imax], 'maxStunde': imax,
        'heizgrenzeC': HEIZGRENZE,
        'heizgradstundenKh': round(sum(max(0.0, HEIZGRENZE - t) for t in temp), 1)
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--raddatabase', default=None, help='Standard: wie in data/pv/hannover/index.json')
    ap.add_argument('--tmy-neu', action='store_true', help='TMY-Monate neu bei PVGIS abfragen statt aus den PV-Profilen zu übernehmen')
    ap.add_argument('--ca-datei', default=None, help='CA-Zertifikat (PEM) z. B. eines Firmen-Proxys')
    args = ap.parse_args()
    pv.CA_DATEI = args.ca_datei

    with open(PV_INDEX, encoding='utf-8') as f:
        pv_index = json.load(f)
    raddb = args.raddatabase or pv_index.get('pvgis', {}).get('raddatabase', 'PVGIS-SARAH3')
    if args.tmy_neu:
        monate, _, _ = pv.tmy_monate(raddb)
    else:
        monate = {int(k): int(v) for k, v in pv_index['pvgis']['tmy_monate'].items()}
    print('TMY-Monate:', ', '.join('%02d/%d' % (m, monate[m]) for m in range(1, 13)))

    werte, minute, inputs = temperaturreihe(raddb, min(monate.values()), max(monate.values()))
    temp = typisches_jahr(werte, monate, minute)
    k = kennwerte(temp)
    print('Jahresmittel %.1f °C, Minimum %.1f °C (Stunde %d), Heizgradstunden %.0f Kh' % (k['mittelC'], k['minC'], k['minStunde'], k['heizgradstundenKh']))

    os.makedirs(ZIEL, exist_ok=True)
    daten = {
        'schemaVersion': 1, 'art': 'temperatur', 'standort': pv.STANDORT,
        'einheit': '°C (Lufttemperatur in 2 m Höhe, T2m)',
        'zeitbasis': 'MEZ ohne Sommerzeit, Index 0 = 01.01. 00:00–01:00, 8760 Stunden, ohne 29.02.',
        'zeitbezug': 'Wert der Stunde [h, h+1) MEZ = Momentanwert zur Intervallmitte h:30, linear zwischen den PVGIS-Zeitstempeln interpoliert (wie die PV-Profile).',
        'quelle': 'PVGIS (JRC) seriescalc, Meteodaten ERA5 – gleiche Abfrage und gleiche TMY-Monatsjahre wie die PV-Profile',
        'pvgis': {'api': pv.API, 'raddatabase': raddb, 'meteo_data': inputs.get('meteo_data', {}), 'tmy_monate': {str(m): monate[m] for m in range(1, 13)}},
        'kennwerte': k,
        'erzeugt': dt.date.today().isoformat(),
        'werkzeug': 'tools/build_wetter.py',
        'werte': temp
    }
    pfad = os.path.join(ZIEL, 'temperatur.json')
    with open(pfad, 'w', encoding='utf-8') as f:
        json.dump(daten, f, ensure_ascii=False, separators=(',', ':'))
    print('geschrieben:', os.path.relpath(pfad, ROOT))
    if shutil.which('node'):
        subprocess.run(['node', os.path.join(ROOT, 'tools', 'build_data_js.js')], check=False)


if __name__ == '__main__':
    main()
