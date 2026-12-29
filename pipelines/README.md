# Duomenų parsiuntimo ir konvertavimo įrankiai

Šiame aplanke pateikti Python scenarijai (be išorinių priklausomybių, tik standartinė Python 3 biblioteka), skirti „E. kalbos“ senosios graikų–lietuvių kalbų žodyno duomenims parsiųsti ir paruošti PWA programėlei:

1. **Parsiuntimas iš `ekalba.lt`** (`scrape_ekalba_gr_lt.py`):
   ```bash
   python3 pipelines/scrape_ekalba_gr_lt.py \
     --out ekalba_gr_lt.sqlite \
     --export-jsonl ekalba_gr_lt.jsonl
   ```

2. **Konvertavimas į minimalų JSON ir suspaudimas** (`convert_to_minimal_json.py`):
   ```bash
   python3 pipelines/convert_to_minimal_json.py \
     --db ekalba_gr_lt.sqlite \
     --out ekalba_gr_lt_minimal.json
   gzip -c -9 ekalba_gr_lt_minimal.json > public/data/ekalba_gr_lt_minimal.json.gz
   ```

3. **Paieškos indekso prekompiliavimas (`DMIX v1` binariniu formatu)** (`build_binary_index.py`):
   ```bash
   python3 pipelines/build_binary_index.py \
     --input public/data/ekalba_gr_lt_minimal.json.gz \
     --out public/data/ekalba_gr_lt_index.bin.gz
   ```
   *(Senasis JSON Trie scenarijus `build_search_index.py` paliktas tik archyvui.)*

4. **Diorisis morfologinė duomenų bazė (nepriklausomas etapas, CC BY 4.0)** (`build_diorisis_db.py`):
   - Parsisiųskite `Diorisis.zip` iš Figshare (`doi:10.6084/m9.figshare.6187256`) į `pipelines/data/Diorisis.zip` (aplankas ignoruojamas git'e).
   - Sugeneruokite SQLite morfologinę duomenų bazę ir suderinimo ataskaitą:
     ```bash
     python3 pipelines/build_diorisis_db.py \
       --diorisis pipelines/data/Diorisis.zip \
       --dict public/data/ekalba_gr_lt_minimal.json.gz \
       --overrides pipelines/diorisis_overrides.json \
       --out-db pipelines/data/diorisis_dumcius_morph.sqlite \
       --out-report pipelines/data/diorisis_alignment_report.json
     ```
   - Testai:
     ```bash
     python3 -m unittest discover -s pipelines -p 'test_*.py' -v
     ```

Pilnas neapdorotas žodyno eksportas (22 803 įrašai) taip pat saugomas archyve `data/ekalba_gr_lt.jsonl.zip`.
