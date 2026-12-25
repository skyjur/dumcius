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

3. **Paieškos ir klaviatūros indekso prekompiliavimas** (`build_search_index.py`):
   ```bash
   python3 pipelines/build_search_index.py \
     --input public/data/ekalba_gr_lt_minimal.json.gz \
     --out public/data/ekalba_gr_lt_index.json.gz
   ```

Pilnas neapdorotas žodyno eksportas (22 803 įrašai) taip pat saugomas archyve `data/ekalba_gr_lt.jsonl.zip`.
