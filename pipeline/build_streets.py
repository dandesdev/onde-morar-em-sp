"""Street list for the region tool: every street segment of the city with its full name and house numbers.

Usage: python -P pipeline/build_streets.py   (reads OMSP_WORK/raw, writes OMSP_OUT/streets/)

Source: GeoSampa "classificação viária" (CET), one feature per block-long segment, with the official
street code (CADLOG), the name split into type / title / preposition / name, and the house-number ranges.
Names come in upper case without accents ("R SOLD ALBINO CESAR"); they are written out in full
("Rua Soldado Albino Cesar") and the common accents are restored. The official string is kept too.

Output, split in TILE-degree tiles so the browser downloads only what a region touches:
  streets/index.json    {"v": 2, "q": 100000, "x0": lon, "y0": lat, "tile": deg, "cls": ["Local", ...], "tiles": ["3_7", ...]}
  streets/<tx>_<ty>.json.gz
      {"st": [[name, official, code], ...],                      streets used in this tile
       "seg": [[id, st, cls, n0, n1, x, y, dx, dy, ...], ...]}  one per block-long segment
  Coordinates are integers: (lon - x0) * q, (lat - y0) * q, then deltas. A segment that crosses tiles is
  repeated in each, with the same id. n0 / n1: house number at the first / last point of the segment's line
  (0 = unknown), so the browser can estimate the numbers of the part of a block inside a drawn region.
  (v1 had the lowest / highest number instead, in that order.)
"""
import gzip
import json
import os
import re
import shutil
import sys
from pathlib import Path

from shapely.geometry import LineString

ROOT = Path(__file__).resolve().parents[1]
WORK = Path(os.environ.get("OMSP_WORK", ROOT / "work"))
OUT = Path(os.environ.get("OMSP_OUT", ROOT / "data"))
SRC = WORK / "raw/geosampa/classificacao_viaria_cet.geojson"
X0, Y0, Q = -46.84, -24.02, 100000
SIMPLIFY = 0.00003  # degrees, ~3 m: plenty to clip streets to a hand-drawn polygon
TILE = 0.04  # degrees (~4 km): the browser loads only the tiles a region touches

TYPES = {
    "R": "Rua", "AV": "Avenida", "PC": "Praça", "TV": "Travessa", "VE": "Viela", "ES": "Estrada", "AC": "Acesso",
    "VIA": "Via", "AL": "Alameda", "PS": "Passagem", "ESC": "Escadaria", "LG": "Largo", "VD": "Viaduto",
    "PA": "Passarela", "RV": "Rodovia", "VL": "Vila", "RP": "Rua Particular", "PQ": "Parque", "PTE": "Ponte",
    "CV": "Complexo Viário", "ALC": "Alça", "TVP": "Travessa Particular", "PTL": "Pontilhão", "VEP": "Viela Particular",
    "RPJ": "Rua Projetada", "TN": "Túnel", "BC": "Beco", "BEC": "Beco", "CM": "Caminho", "PQM": "Parque Municipal", "JD": "Jardim",
    "CPA": "Ciclopassarela", "LOG": "Logradouro",
}
TITLES = {
    "DR": "Doutor", "DRA": "Doutora", "PROF": "Professor", "PROFA": "Professora", "S": "São", "ENG": "Engenheiro",
    "ENGA": "Engenheira", "PDE": "Padre", "CEL": "Coronel", "STA": "Santa", "STO": "Santo", "GAL": "General",
    "DOM": "Dom", "DONA": "Dona", "BR": "Barão", "BRA": "Baronesa", "NSRA": "Nossa Senhora", "PRES": "Presidente",
    "CAP": "Capitão", "MIN": "Ministro", "FREI": "Frei", "MAL": "Marechal", "COMEN": "Comendador", "SEN": "Senador",
    "BRIG": "Brigadeiro", "DEP": "Deputado", "DESEM": "Desembargador", "CONS": "Conselheiro", "TTE": "Tenente",
    "MAJ": "Major", "VISC": "Visconde", "VER": "Vereador", "SOLD": "Soldado", "CD": "Conde", "CDSSA": "Condessa",
    "MAEST": "Maestro", "MONS": "Monsenhor", "SARG": "Sargento", "ALM": "Almirante", "JORN": "Jornalista",
    "MARQ": "Marquês", "EMB": "Embaixador", "ARQ": "Arquiteto", "CON": "Cônego", "CABO": "Cabo",
    "COMTE": "Comandante", "REV": "Reverendo", "IRMA": "Irmã", "IRMAO": "Irmão", "PAST": "Pastor",
    "GOV": "Governador", "MADRE": "Madre", "CARD": "Cardeal", "PREF": "Prefeito", "TTCEL": "Tenente-Coronel",
    "PRSA": "Princesa", "PRINC": "Príncipe", "REG": "Regente", "APOST": "Apóstolo", "DUQ": "Duque",
    "DUQSA": "Duquesa", "VIG": "Vigário", "REI": "Rei", "MEST": "Mestre", "PAPA": "Papa", "BISP": "Bispo",
    "ALF": "Alferes", "AGRIM": "Agrimensor", "DEL": "Delegado", "SR": "Senhor", "SRA": "Senhora",
}
PREPS = {"DE", "DA", "DO", "DAS", "DOS"}
LOWER = {"DE", "DA", "DO", "DAS", "DOS", "E", "DI", "DEL", "DELLA", "VON", "VAN"}
ROMAN = re.compile(r"^(?=[IVXLC]+$)C{0,3}(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$")
# frequent words whose accent is not predictable from the ending
ACCENTS = {
    "JOSE": "José", "ANTONIO": "Antônio", "ANTONIA": "Antônia", "LUIS": "Luís", "JULIO": "Júlio", "JULIA": "Júlia",
    "ANDRE": "André", "INACIO": "Inácio", "CANDIDO": "Cândido", "TOMAS": "Tomás", "ALVARO": "Álvaro",
    "ALVARES": "Álvares", "CESAR": "César", "JERONIMO": "Jerônimo", "EUGENIO": "Eugênio", "AMERICO": "Américo",
    "OTAVIO": "Otávio", "MAURICIO": "Maurício", "CORREGO": "Córrego", "AMELIA": "Amélia", "AGUA": "Água",
    "BRAS": "Brás", "VITORIA": "Vitória", "HORACIO": "Horácio", "CAMARA": "Câmara", "VIRGILIO": "Virgílio",
    "FRANCA": "França", "MARIO": "Mário", "EMILIO": "Emílio", "SERGIO": "Sérgio", "CLAUDIO": "Cláudio",
    "FLAVIO": "Flávio", "FABIO": "Fábio", "GETULIO": "Getúlio", "ROGERIO": "Rogério", "GREGORIO": "Gregório",
    "VITORIO": "Vitório", "ARAUJO": "Araújo", "LOURENCO": "Lourenço", "MENDONCA": "Mendonça", "GONCALVES": "Gonçalves",
    "GONCALO": "Gonçalo", "ESTEVAO": "Estêvão", "MONICA": "Mônica", "ANGELO": "Ângelo",
    "ANGELA": "Ângela", "LUCIA": "Lúcia", "LUCIO": "Lúcio", "VALERIO": "Valério",
    "PLINIO": "Plínio", "ACACIO": "Acácio", "ACACIAS": "Acácias", "INDIA": "Índia", "INDIO": "Índio",
    "PARANA": "Paraná", "AMAPA": "Amapá", "PIAUI": "Piauí", "GOIAS": "Goiás", "CEARA": "Ceará",
    "MARANHAO": "Maranhão", "JAPAO": "Japão", "AMAZONIA": "Amazônia", "AMERICA": "América", "AFRICA": "África",
    "ITALIA": "Itália", "BELGICA": "Bélgica", "GRECIA": "Grécia", "PATRIA": "Pátria",
    "REPUBLICA": "República", "MEXICO": "México", "PAULICEIA": "Paulicéia",
    "SABIA": "Sabiá", "JACANA": "Jaçanã",
    "CAPAO": "Capão", "TATUAPE": "Tatuapé", "BUTANTA": "Butantã",
    "ANHANGABAU": "Anhangabaú", "JARAGUA": "Jaraguá",
    "BELEM": "Belém", "CONSOLACAO": "Consolação", "MEMORIA": "Memória",
    "HISTORIA": "História", "GLORIA": "Glória", "ROSARIO": "Rosário", "ORFAOS": "Órfãos",
    "ESPIRITO": "Espírito", "SANTISSIMA": "Santíssima", "MAE": "Mãe", "MAES": "Mães", "IRMAOS": "Irmãos",
    "CORACAO": "Coração", "SEBASTIAO": "Sebastião", "SIMAO": "Simão", "JOAO": "João", "SAO": "São",
    "MAGALHAES": "Magalhães", "GUIMARAES": "Guimarães", "SIMOES": "Simões", "ROMAO": "Romão",
    "NUNCIO": "Núncio", "VENANCIO": "Venâncio", "LAERCIO": "Laércio", "ANESIO": "Anésio", "ATILIO": "Atílio",
    "ROMULO": "Rômulo", "TEOFILO": "Teófilo", "AURELIO": "Aurélio",
    "CICERO": "Cícero", "DARIO": "Dário", "HELIO": "Hélio", "ELIO": "Élio", "TULIO": "Túlio", "ZELIA": "Zélia",
    "CECILIA": "Cecília", "EMILIA": "Emília", "LIDIA": "Lídia", "SILVERIO": "Silvério",
    "CANDIDA": "Cândida", "ANALIA": "Anália", "NAZARE": "Nazaré", "JACARE": "Jacaré",
    "ANTARTICA": "Antártica",
}


def word(w):
    """One word of an upper-case, unaccented official name to title case with its likely accent."""
    if w in ACCENTS:
        return ACCENTS[w]
    if w in LOWER:
        return w.lower()
    if ROMAN.match(w) and len(w) > 1:
        return w
    if not w.isalpha():  # "D'AGUA", "BEIJA-FLOR", "(J." etc.: capitalise each piece
        return re.sub(r"[A-Z]+", lambda m: word(m.group(0)) if len(m.group(0)) > 1 else m.group(0), w)
    t = w.capitalize()
    if len(w) > 4:  # endings that are (almost) always accented in Portuguese
        for end, rep in (("COES", "ções"), ("CAO", "ção"), ("SOES", "sões"), ("OES", "ões"), ("AO", "ão"),
                         ("ENCIA", "ência"), ("ANCIA", "ância")):
            if w.endswith(end):
                return t[: -len(end)] + rep
    return t


def full_name(p):
    raw = re.sub(r"\s+", " ", (p.get("nm_logradouro_completo") or "").replace("�", "")).strip()
    tipo = (p.get("cd_tipo_logradouro") or "").upper().strip()
    nome = re.sub(r"\s+", " ", (p.get("nm_logradouro") or "").replace("�", "")).strip()
    if not nome:  # older cached downloads only carry the full string: "R SOLD ALBINO CESAR"
        parts = raw.split(" ")
        tipo, nome = (parts[0], " ".join(parts[1:])) if len(parts) > 1 else ("", raw)
    titulo = (p.get("cd_titulo_logradouro") or "").upper().strip()
    prep = (p.get("cd_preposicao_logradouro") or "").upper().strip()
    out = [TYPES.get(tipo, tipo)]
    if titulo:
        out.append(TITLES.get(titulo, titulo))
    if prep in PREPS:
        out.append(prep.lower())
    # text in parentheses is a CET locality code for unnamed streets ("(J. JANIOPOLIS-CNG)"): keep it as is
    m = re.match(r"^(.*?)(\s*\(.*)?$", nome)
    words = m.group(1).split()
    out += [w if len(words) == 1 and w in LOWER else word(w) for w in words]  # "Rua E" is a name, not "and"
    name = " ".join(x for x in out if x) + (m.group(2) or "")
    name = name.replace("Sem Denominação", "sem denominação").replace("Sem Nome", "sem nome")
    return name[0].upper() + name[1:] if name else raw, raw


def numbers(p):
    """House numbers at the start and at the end of the block, in the CET's order (0 = unknown)."""
    ok = lambda v: isinstance(v, (int, float)) and 0 < v < 100000
    ini = [int(p[k]) for k in ("cd_numero_inicial_par_logradouro", "cd_numero_inicial_impar_logradouro") if ok(p.get(k))]
    fin = [int(p[k]) for k in ("cd_numero_final_par_logradouro", "cd_numero_final_impar_logradouro") if ok(p.get(k))]
    if ini and fin:
        return min(ini), max(fin)
    if ini or fin:
        n = (ini or fin)[0]
        return n, n
    return 0, 0


def orient(segs, ends):
    """The CET draws ~92% of the blocks in the direction the numbers grow; the others run backwards.
    A block whose lower-numbered neighbour on the same street touches its END (or whose higher-numbered
    neighbour touches its START) is drawn backwards: swap its numbers so n0 belongs to the line's first point.
    Returns how many were swapped."""
    by_point = {}
    for i, (st, a, b, p0, p1) in enumerate(ends):
        if a > 0 and b > 0:
            by_point.setdefault((st, p0), []).append(i)
            by_point.setdefault((st, p1), []).append(i)
    swapped = 0
    for i, (st, a, b, p0, p1) in enumerate(ends):
        if not (a > 0 and b > 0) or a == b:
            continue
        lo, hi = min(a, b), max(a, b)
        fwd = back = 0
        for pt, at_start in ((p0, True), (p1, False)):
            for j in by_point.get((st, pt), []):
                if j == i:
                    continue
                _, na, nb, _, _ = ends[j]
                nlo, nhi = min(na, nb), max(na, nb)
                lower, higher = nhi <= lo + 2, nlo >= hi - 2
                if (lower and at_start) or (higher and not at_start):
                    fwd += 1
                elif (lower and not at_start) or (higher and at_start):
                    back += 1
        # numbers grow along the line when a < b and the neighbours agree; flip when they disagree
        grows = a < b
        if back > fwd:
            grows = not grows
        n0, n1 = (lo, hi) if grows else (hi, lo)
        if (n0, n1) != (a, b):
            swapped += 1
        segs[i] = (*segs[i][:2], n0, n1, segs[i][4])
    return swapped


def main():
    feats = json.loads(SRC.read_text(encoding="utf-8"))["features"]
    cls, streets, key_of, segs, ends = [], [], {}, [], []
    for f in feats:
        g, p = f.get("geometry"), f["properties"]
        if not g or g["type"] != "LineString" or len(g["coordinates"]) < 2:
            continue
        name, raw = full_name(p)
        if not raw:
            continue
        key = (p.get("cd_logradouro"), raw)
        if key not in key_of:
            key_of[key] = len(streets)
            streets.append([name, raw, p.get("cd_logradouro")])
        c = p.get("dc_tipo_classificacao_viaria") or ""
        if c not in cls:
            cls.append(c)
        line = LineString(g["coordinates"]).simplify(SIMPLIFY)
        pts = [(round((x - X0) * Q), round((y - Y0) * Q)) for x, y in line.coords]
        pts = [b for a, b in zip([None] + pts, pts) if a != b]
        if len(pts) < 2:
            continue
        a, b = numbers(p)
        segs.append((key_of[key], cls.index(c), a, b, pts))
        first, last = g["coordinates"][0], g["coordinates"][-1]
        ends.append((key_of[key], a, b, (round(first[0], 6), round(first[1], 6)), (round(last[0], 6), round(last[1], 6))))
    swapped = orient(segs, ends)
    if len(segs) < 100000 or len(streets) < 30000:
        raise SystemExit(f"only {len(segs)} segments / {len(streets)} streets; refusing to write the street tiles")

    # a segment goes into every tile its bounding box touches; the browser dedups by segment id
    step = round(TILE * Q)
    tiles = {}
    for gid, (st, c, n0, n1, pts) in enumerate(segs):
        xs, ys = [x for x, _ in pts], [y for _, y in pts]
        flat = [pts[0][0], pts[0][1]]
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            flat += [bx - ax, by - ay]
        for tx in range(min(xs) // step, max(xs) // step + 1):
            for ty in range(min(ys) // step, max(ys) // step + 1):
                t = tiles.setdefault(f"{tx}_{ty}", {"st": [], "of": {}, "seg": []})
                if st not in t["of"]:
                    t["of"][st] = len(t["st"])
                    t["st"].append(streets[st])
                t["seg"].append([gid, t["of"][st], c, n0, n1, *flat])

    tmp = OUT / "streets.tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    total = 0
    for k, t in tiles.items():
        body = json.dumps({"st": t["st"], "seg": t["seg"]}, ensure_ascii=False, separators=(",", ":"))
        (tmp / f"{k}.json.gz").write_bytes(gzip.compress(body.encode("utf-8"), 9))
        total += (tmp / f"{k}.json.gz").stat().st_size
    index = {"v": 2, "q": Q, "x0": X0, "y0": Y0, "tile": TILE, "cls": cls, "tiles": sorted(tiles),
             "streets": len(streets), "segments": len(segs)}
    (tmp / "index.json").write_text(json.dumps(index, separators=(",", ":")), encoding="utf-8")
    dest = OUT / "streets"
    old = OUT / "streets.old"
    shutil.rmtree(old, ignore_errors=True)
    if dest.exists():
        os.replace(dest, old)
    os.replace(tmp, dest)
    shutil.rmtree(old, ignore_errors=True)
    sizes = sorted((dest / f"{k}.json.gz").stat().st_size for k in tiles)
    print(f"streets: {len(streets)} streets, {len(segs)} segments, {len(tiles)} tiles, {total / 1e6:.1f} MB gz "
          f"(largest tile {sizes[-1] / 1e3:.0f} kB, median {sizes[len(sizes) // 2] / 1e3:.0f} kB); "
          f"{swapped} blocks drawn against their numbering turned round", flush=True)


if __name__ == "__main__":
    if len(sys.argv) > 1:
        SRC = Path(sys.argv[1])
    main()
